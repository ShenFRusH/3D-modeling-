import type { EntityId } from '../id';
import { aabbIntersectRay } from '../math/aabb';
import { mat4TransformPoint, type Mat4 } from '../math/mat4';
import { vec3, vec3Dot, type Vec3 } from '../math/vec3';
import type { SceneGraph } from '../scene/sceneGraph';
import type { SceneObject } from '../scene/sceneObject';
import type { Ray } from '../spatial/bvh';
import {
  isWorldPointVisible,
  screenPointToWorldRay,
  transformRayToLocal,
} from '../spatial/picking';
import {
  distPointToSegment2D,
  projectWorldPoint,
} from './gizmoMath';

/**
 * AutoCAD / ArchiCAD-style Multi-Type 3D Snapping Subsystem:
 * - Optional master toggle (`enabled`) from touch toolbar
 * - Independently toggleable snap types (combinable like AutoCAD OSNAP / ArchiCAD Snap):
 *   - 'vertex'   : Конточка / Вершина (Square marker □)
 *   - 'midpoint' : Середина ребра (Triangle marker △)
 *   - 'center'   : Центр грани / объекта (Circle marker ○)
 *   - 'edge'     : Ближайшая точка на ребре (Hourglass / X-diamond marker ⧖)
 *   - 'face'     : Поверхность / Грань (Target circle marker ⊙)
 *   - 'grid'     : Сетка / Шаг (Перекрестие + для координат, угла и масштаба)
 * - Strictly respects scene occlusion so hidden back elements are never snapped to
 */

export type SnapType = 'vertex' | 'midpoint' | 'center' | 'edge' | 'face' | 'grid';

export type SnapTypesMap = Record<SnapType, boolean>;

export interface SnapSettings {
  enabled: boolean;
  types: SnapTypesMap;
  gridStep: number;
  angleStepDeg: number;
  scaleStep: number;
}

export const DEFAULT_SNAP_SETTINGS: SnapSettings = {
  enabled: false,
  types: {
    vertex: true,
    midpoint: true,
    center: true,
    edge: false,
    face: false,
    grid: true,
  },
  gridStep: 0.5,
  angleStepDeg: 15,
  scaleStep: 0.1,
};

export const SNAP_TYPE_LABELS: ReadonlyArray<{
  type: SnapType;
  label: string;
  shortLabel: string;
  cadHint: string;
}> = [
  {
    type: 'vertex',
    label: 'Вершина / Конточка',
    shortLabel: 'Вершина',
    cadHint: 'Углы и вершины геометрии (□)',
  },
  {
    type: 'midpoint',
    label: 'Середина ребра',
    shortLabel: 'Середина',
    cadHint: 'Точная середина рёбер (△)',
  },
  {
    type: 'center',
    label: 'Центр грани / объекта',
    shortLabel: 'Центр',
    cadHint: 'Центр граней и геометрический центр объектов (○)',
  },
  {
    type: 'edge',
    label: 'Ближайшая на ребре',
    shortLabel: 'Ребро',
    cadHint: 'Произвольная точка вдоль ребра (⧖)',
  },
  {
    type: 'face',
    label: 'Поверхность (грань)',
    shortLabel: 'Грань',
    cadHint: 'Проекция на видимую поверхность (⊙)',
  },
  {
    type: 'grid',
    label: 'Сетка и шаг (угла / масштаба)',
    shortLabel: 'Сетка',
    cadHint: 'Привязка к шагу сетки, угла и масштаба (+)',
  },
];

export interface SnapPointResult {
  worldPoint: Vec3;
  kind: SnapType;
  label: string;
  screenX: number;
  screenY: number;
  targetObjectId: EntityId | null;
}

export interface SnapQueryOptions {
  scene: SceneGraph;
  types: SnapTypesMap;
  screenX: number;
  screenY: number;
  viewportWidth: number;
  viewportHeight: number;
  viewProjectionMatrix: Mat4;
  cameraPosition: Vec3;
  /** Object excluded from snapping (used in Object transform mode) */
  excludeObjectId?: EntityId | null;
  /** Dragged vertex IDs on the active edited object to skip self-snapping */
  activeObjectId?: EntityId | null;
  excludedVertexIds?: ReadonlySet<EntityId>;
  /** Screen-space magnetic snap radius in CSS pixels */
  snapRadiusPx?: number;
}

export function getSnapKindLabel(kind: SnapType): string {
  switch (kind) {
    case 'vertex':
      return 'Вершина';
    case 'midpoint':
      return 'Середина';
    case 'center':
      return 'Центр';
    case 'edge':
      return 'На ребре';
    case 'face':
      return 'Поверхность';
    case 'grid':
      return 'Сетка';
  }
}

export function snapScalarToStep(value: number, step: number): number {
  const safeStep = Math.max(0.001, Math.abs(step));
  const snapped = Math.round(value / safeStep) * safeStep;
  return Math.round(snapped * 1e6) / 1e6;
}

export function snapVec3ToGrid(p: Vec3, gridStep: number): Vec3 {
  return {
    x: snapScalarToStep(p.x, gridStep),
    y: snapScalarToStep(p.y, gridStep),
    z: snapScalarToStep(p.z, gridStep),
  };
}

export function snapAngleDeltaRadians(angleRad: number, angleStepDeg: number): number {
  const safeDeg = Math.max(0.1, Math.min(180, Math.abs(angleStepDeg)));
  const stepRad = (safeDeg * Math.PI) / 180;
  return Math.round(angleRad / stepRad) * stepRad;
}

export function snapScaleFactor(
  baseScaleComponent: number,
  rawFactor: number,
  scaleStep: number,
  minScale = 0.05,
): number {
  const safeBase = Math.max(1e-4, Math.abs(baseScaleComponent));
  const rawScale = safeBase * rawFactor;
  const snappedScale = Math.max(minScale, snapScalarToStep(rawScale, scaleStep));
  return snappedScale / safeBase;
}

function closestParamOnSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-8) return 0.5;
  return Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
}

function raycastSceneExcludingObject(
  scene: SceneGraph,
  worldRay: Ray,
  excludeObjectId: EntityId | null,
): { objectId: EntityId; distance: number; hitPointWorld: Vec3; faceId: number } | null {
  const objects = scene.getAllObjects();
  const invDirX = Math.abs(worldRay.direction.x) > 1e-8 ? 1 / worldRay.direction.x : Infinity;
  const invDirY = Math.abs(worldRay.direction.y) > 1e-8 ? 1 / worldRay.direction.y : Infinity;
  const invDirZ = Math.abs(worldRay.direction.z) > 1e-8 ? 1 / worldRay.direction.z : Infinity;

  let bestDist = Infinity;
  let best: { objectId: EntityId; distance: number; hitPointWorld: Vec3; faceId: number } | null =
    null;

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (!obj.isEffectivelyVisible() || !obj.mesh) continue;
    if (isObjectExcluded(obj, excludeObjectId)) continue;

    const boxT = aabbIntersectRay(
      obj.worldBounds,
      worldRay.origin,
      invDirX,
      invDirY,
      invDirZ,
      bestDist,
    );
    if (boxT === Infinity) continue;

    const localRay = transformRayToLocal(worldRay, obj.transform.worldMatrix);
    if (!localRay) continue;

    const bvh = obj.getBvh();
    if (!bvh) continue;

    const hit = bvh.raycast(localRay);
    if (!hit) continue;

    const hitWorld = mat4TransformPoint(vec3(), obj.transform.worldMatrix, hit.hitPoint);
    const dx = hitWorld.x - worldRay.origin.x;
    const dy = hitWorld.y - worldRay.origin.y;
    const dz = hitWorld.z - worldRay.origin.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (dist < bestDist) {
      bestDist = dist;
      best = {
        objectId: obj.id,
        distance: dist,
        hitPointWorld: hitWorld,
        faceId: hit.faceId,
      };
    }
  }

  return best;
}

function isObjectExcluded(obj: SceneObject, excludeObjectId?: EntityId | null): boolean {
  if (excludeObjectId === undefined || excludeObjectId === null) return false;
  return obj.id === excludeObjectId || obj.hasAncestor(excludeObjectId);
}

interface SnapCandidate {
  world: Vec3;
  kind: SnapType;
  screenX: number;
  screenY: number;
  score: number;
  objectId: EntityId;
  skipOcclusionCheck?: boolean;
}

/**
 * Evaluates all enabled AutoCAD/ArchiCAD object-snap types (`vertex`, `midpoint`,
 * `center`, `edge`, `face`) near `(screenX, screenY)` and returns the highest-priority
 * unoccluded snap point.
 */
export function findGeometrySnapTarget(options: SnapQueryOptions): SnapPointResult | null {
  const {
    scene,
    types,
    screenX,
    screenY,
    viewportWidth,
    viewportHeight,
    viewProjectionMatrix,
    cameraPosition,
    excludeObjectId = null,
    activeObjectId = null,
    excludedVertexIds,
    snapRadiusPx = 42,
  } = options;

  const checkAnyGeometry =
    types.vertex || types.midpoint || types.center || types.edge || types.face;
  if (!checkAnyGeometry) return null;

  const objects = scene.getAllObjects();
  const candidates: SnapCandidate[] = [];
  const worldPt = vec3();

  // Priority score bonuses (smaller = stronger magnetic preference, AutoCAD style):
  // Vertex (0) -> Midpoint (3) -> Center (6) -> Nearest Edge (12) -> Surface Face (18)
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (!obj.isEffectivelyVisible() || !obj.mesh) continue;
    if (isObjectExcluded(obj, excludeObjectId)) continue;

    const skipSet =
      activeObjectId !== null && obj.id === activeObjectId ? excludedVertexIds : undefined;

    // 1. Vertex / Endpoint snap
    if (types.vertex) {
      for (const v of obj.mesh.vertices.values()) {
        if (skipSet && skipSet.has(v.id)) continue;

        mat4TransformPoint(worldPt, obj.transform.worldMatrix, v);
        const proj = projectWorldPoint(
          worldPt,
          viewProjectionMatrix,
          viewportWidth,
          viewportHeight,
        );
        if (!proj.visible) continue;

        const distPx = Math.hypot(screenX - proj.x, screenY - proj.y);
        if (distPx > snapRadiusPx) continue;

        candidates.push({
          world: { x: worldPt.x, y: worldPt.y, z: worldPt.z },
          kind: 'vertex',
          screenX: proj.x,
          screenY: proj.y,
          score: distPx + proj.depth * 1.5,
          objectId: obj.id,
        });
      }
    }

    // 2. Edge Midpoint & Nearest Edge snaps
    if (types.midpoint || types.edge) {
      for (const edge of obj.mesh.edges.values()) {
        const he = obj.mesh.halfEdges.get(edge.halfEdgeId);
        if (!he) continue;
        if (skipSet && (skipSet.has(he.originVertexId) || skipSet.has(he.targetVertexId))) {
          continue;
        }
        const va = obj.mesh.vertices.get(he.originVertexId);
        const vb = obj.mesh.vertices.get(he.targetVertexId);
        if (!va || !vb) continue;

        const worldA = mat4TransformPoint(vec3(), obj.transform.worldMatrix, va);
        const worldB = mat4TransformPoint(vec3(), obj.transform.worldMatrix, vb);
        const projA = projectWorldPoint(
          worldA,
          viewProjectionMatrix,
          viewportWidth,
          viewportHeight,
        );
        const projB = projectWorldPoint(
          worldB,
          viewProjectionMatrix,
          viewportWidth,
          viewportHeight,
        );
        if (!projA.visible || !projB.visible) continue;

        if (types.midpoint) {
          const midWorld: Vec3 = {
            x: (worldA.x + worldB.x) * 0.5,
            y: (worldA.y + worldB.y) * 0.5,
            z: (worldA.z + worldB.z) * 0.5,
          };
          const midProj = projectWorldPoint(
            midWorld,
            viewProjectionMatrix,
            viewportWidth,
            viewportHeight,
          );
          if (midProj.visible) {
            const distMid = Math.hypot(screenX - midProj.x, screenY - midProj.y);
            if (distMid <= snapRadiusPx * 0.85) {
              candidates.push({
                world: midWorld,
                kind: 'midpoint',
                screenX: midProj.x,
                screenY: midProj.y,
                score: distMid + 3 + midProj.depth * 1.5,
                objectId: obj.id,
              });
            }
          }
        }

        if (types.edge) {
          const distEdge = distPointToSegment2D(
            screenX,
            screenY,
            projA.x,
            projA.y,
            projB.x,
            projB.y,
          );
          if (distEdge <= snapRadiusPx * 0.85) {
            const u = closestParamOnSegment2D(
              screenX,
              screenY,
              projA.x,
              projA.y,
              projB.x,
              projB.y,
            );
            const ptWorld: Vec3 = {
              x: worldA.x + (worldB.x - worldA.x) * u,
              y: worldA.y + (worldB.y - worldA.y) * u,
              z: worldA.z + (worldB.z - worldA.z) * u,
            };
            const ptProj = projectWorldPoint(
              ptWorld,
              viewProjectionMatrix,
              viewportWidth,
              viewportHeight,
            );
            if (ptProj.visible) {
              candidates.push({
                world: ptWorld,
                kind: 'edge',
                screenX: ptProj.x,
                screenY: ptProj.y,
                score: distEdge + 12 + ptProj.depth * 1.5,
                objectId: obj.id,
              });
            }
          }
        }
      }
    }

    // 3. Center snap (object geometric origin + face centroids)
    if (types.center) {
      // Object origin (geometric center)
      if (!activeObjectId || obj.id !== activeObjectId) {
        const objOrigin = mat4TransformPoint(vec3(), obj.transform.worldMatrix, vec3(0, 0, 0));
        const originProj = projectWorldPoint(
          objOrigin,
          viewProjectionMatrix,
          viewportWidth,
          viewportHeight,
        );
        if (originProj.visible) {
          const distOrig = Math.hypot(screenX - originProj.x, screenY - originProj.y);
          if (distOrig <= snapRadiusPx * 0.85) {
            candidates.push({
              world: objOrigin,
              kind: 'center',
              screenX: originProj.x,
              screenY: originProj.y,
              score: distOrig + 6 + originProj.depth * 1.5,
              objectId: obj.id,
              skipOcclusionCheck: true, // Object origin sits inside closed solid mesh
            });
          }
        }
      }

      // Face centers
      for (const face of obj.mesh.faces.values()) {
        const vertIds = obj.mesh.getFaceVertexIds(face.id);
        if (vertIds.length < 3) continue;
        if (skipSet && vertIds.some((vid) => skipSet.has(vid))) continue;

        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (let k = 0; k < vertIds.length; k++) {
          const v = obj.mesh.vertices.get(vertIds[k])!;
          cx += v.x;
          cy += v.y;
          cz += v.z;
        }
        const inv = 1 / vertIds.length;
        const centerWorld = mat4TransformPoint(
          vec3(),
          obj.transform.worldMatrix,
          vec3(cx * inv, cy * inv, cz * inv),
        );
        const centerProj = projectWorldPoint(
          centerWorld,
          viewProjectionMatrix,
          viewportWidth,
          viewportHeight,
        );
        if (!centerProj.visible) continue;

        const distCenter = Math.hypot(screenX - centerProj.x, screenY - centerProj.y);
        if (distCenter <= snapRadiusPx * 0.8) {
          candidates.push({
            world: centerWorld,
            kind: 'center',
            screenX: centerProj.x,
            screenY: centerProj.y,
            score: distCenter + 6 + centerProj.depth * 1.5,
            objectId: obj.id,
          });
        }
      }
    }
  }

  // 4. Surface / Face BVH raycast snap
  if (types.face) {
    const worldRay = screenPointToWorldRay(
      screenX,
      screenY,
      viewportWidth,
      viewportHeight,
      viewProjectionMatrix,
    );
    const hit = raycastSceneExcludingObject(scene, worldRay, excludeObjectId);
    if (hit) {
      let touchesExcluded = false;
      if (
        activeObjectId !== null &&
        hit.objectId === activeObjectId &&
        excludedVertexIds &&
        excludedVertexIds.size > 0
      ) {
        const obj = scene.getObject(activeObjectId);
        const faceVerts = obj?.mesh?.getFaceVertexIds(hit.faceId) ?? [];
        touchesExcluded = faceVerts.some((vid) => excludedVertexIds.has(vid));
      }

      if (!touchesExcluded) {
        const proj = projectWorldPoint(
          hit.hitPointWorld,
          viewProjectionMatrix,
          viewportWidth,
          viewportHeight,
        );
        if (proj.visible) {
          candidates.push({
            world: hit.hitPointWorld,
            kind: 'face',
            screenX: proj.x,
            screenY: proj.y,
            score: 18 + proj.depth * 1.5,
            objectId: hit.objectId,
            skipOcclusionCheck: true, // BVH already picked the closest visible surface hit
          });
        }
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.score - b.score);

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c.skipOcclusionCheck || isWorldPointVisible(cameraPosition, c.world, scene)) {
      return {
        worldPoint: c.world,
        kind: c.kind,
        label: getSnapKindLabel(c.kind),
        screenX: c.screenX,
        screenY: c.screenY,
        targetObjectId: c.objectId,
      };
    }
  }

  return null;
}

/**
 * Computes the world-space translation delta from `pivotWorld` to `targetWorld`,
 * optionally constrained to a single gizmo axis direction `axisDir`.
 */
export function computeAxisConstrainedSnapDelta(
  pivotWorld: Vec3,
  targetWorld: Vec3,
  axisDir: Vec3 | null,
): Vec3 {
  const dx = targetWorld.x - pivotWorld.x;
  const dy = targetWorld.y - pivotWorld.y;
  const dz = targetWorld.z - pivotWorld.z;

  if (!axisDir) {
    return { x: dx, y: dy, z: dz };
  }

  const proj = vec3Dot({ x: dx, y: dy, z: dz }, axisDir);
  return {
    x: axisDir.x * proj,
    y: axisDir.y * proj,
    z: axisDir.z * proj,
  };
}
