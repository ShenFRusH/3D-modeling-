import type { EntityId } from '../id';
import { aabbIntersectRay } from '../math/aabb';
import { mat4Invert, mat4TransformPoint, type Mat4 } from '../math/mat4';
import { vec3, vec3Normalize, type Vec3 } from '../math/vec3';
import type { SceneGraph } from '../scene/sceneGraph';
import type { SceneObject } from '../scene/sceneObject';
import type { SelectionMode } from '../selection/selection';
import {
  distPointToSegment2D,
  projectWorldPoint,
} from '../tools/gizmoMath';
import {
  clipRayToKeepHalfSpace,
  isPointClippedByPlane,
  type ClipPlaneUniform,
} from '../tools/sectionPlane';
import type { Ray } from './bvh';

/**
 * Ray, occlusion-aware picking, and AutoCAD-style Window/Crossing box selection
 * across SceneObjects and Half-Edge elements (vertices, edges, faces) backed by BVH.
 */

export interface ObjectPickResult {
  objectId: EntityId;
  distance: number;
  faceId: number;
  hitPointWorld: Vec3;
}

export interface ElementPickResult {
  mode: SelectionMode;
  objectId: EntityId;
  elementId: EntityId;
  distance: number;
}

export interface BoxSelectionResult {
  mode: SelectionMode;
  objectId: EntityId | null;
  elementIds: EntityId[];
}

const invVpScratch = new Float32Array(16);
const invModelScratch = new Float32Array(16);

export function screenPointToWorldRay(
  screenX: number,
  screenY: number,
  viewportWidth: number,
  viewportHeight: number,
  viewProjectionMatrix: Mat4,
): Ray {
  const ndcX = (screenX / Math.max(viewportWidth, 1)) * 2 - 1;
  const ndcY = 1 - (screenY / Math.max(viewportHeight, 1)) * 2;

  mat4Invert(invVpScratch, viewProjectionMatrix);

  const nearWorld = mat4TransformPoint(vec3(), invVpScratch, vec3(ndcX, ndcY, -1));
  const farWorld = mat4TransformPoint(vec3(), invVpScratch, vec3(ndcX, ndcY, 1));

  const dir = vec3(
    farWorld.x - nearWorld.x,
    farWorld.y - nearWorld.y,
    farWorld.z - nearWorld.z,
  );
  vec3Normalize(dir, dir);

  return {
    origin: nearWorld,
    direction: dir,
  };
}

export function transformRayToLocal(worldRay: Ray, modelMatrix: Mat4): Ray | null {
  if (!mat4Invert(invModelScratch, modelMatrix)) return null;

  const localOrigin = mat4TransformPoint(vec3(), invModelScratch, worldRay.origin);
  const farWorld: Vec3 = {
    x: worldRay.origin.x + worldRay.direction.x,
    y: worldRay.origin.y + worldRay.direction.y,
    z: worldRay.origin.z + worldRay.direction.z,
  };
  const localFar = mat4TransformPoint(vec3(), invModelScratch, farWorld);
  const localDir = vec3(
    localFar.x - localOrigin.x,
    localFar.y - localOrigin.y,
    localFar.z - localOrigin.z,
  );
  vec3Normalize(localDir, localDir);

  return {
    origin: localOrigin,
    direction: localDir,
  };
}

/**
 * Picks the closest visible SceneObject hit by the world ray using world AABB
 * pre-filtering followed by local BVH ray-triangle intersection.
 */
export function pickSceneObject(
  scene: SceneGraph,
  worldRay: Ray,
  maxDistance = Infinity,
  clipPlane: ClipPlaneUniform | null = null,
): ObjectPickResult | null {
  const clipRange = clipRayToKeepHalfSpace(worldRay, clipPlane, maxDistance);
  if (!clipRange) return null;
  const [tEnter, tExit] = clipRange;

  const queryRay: Ray =
    tEnter > 0
      ? {
          origin: {
            x: worldRay.origin.x + worldRay.direction.x * tEnter,
            y: worldRay.origin.y + worldRay.direction.y * tEnter,
            z: worldRay.origin.z + worldRay.direction.z * tEnter,
          },
          direction: worldRay.direction,
        }
      : worldRay;

  const objects = scene.getAllObjects();
  const invDirX = Math.abs(queryRay.direction.x) > 1e-8 ? 1 / queryRay.direction.x : Infinity;
  const invDirY = Math.abs(queryRay.direction.y) > 1e-8 ? 1 / queryRay.direction.y : Infinity;
  const invDirZ = Math.abs(queryRay.direction.z) > 1e-8 ? 1 / queryRay.direction.z : Infinity;

  let best: ObjectPickResult | null = null;
  let bestDist = tExit;

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (!obj.isEffectivelyVisible() || !obj.mesh) continue;

    // Fast world-space AABB broadphase
    const boxT = aabbIntersectRay(
      obj.worldBounds,
      queryRay.origin,
      invDirX,
      invDirY,
      invDirZ,
      Math.max(0, bestDist - tEnter),
    );
    if (boxT === Infinity) continue;

    const localRay = transformRayToLocal(queryRay, obj.transform.worldMatrix);
    if (!localRay) continue;

    const bvh = obj.getBvh();
    if (!bvh) continue;

    const hit = bvh.raycast(localRay);
    if (!hit) continue;

    const hitWorld = mat4TransformPoint(vec3(), obj.transform.worldMatrix, hit.hitPoint);
    if (isPointClippedByPlane(clipPlane, hitWorld)) continue;

    const dx = hitWorld.x - worldRay.origin.x;
    const dy = hitWorld.y - worldRay.origin.y;
    const dz = hitWorld.z - worldRay.origin.z;
    const worldDist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (worldDist < bestDist) {
      bestDist = worldDist;
      best = {
        objectId: obj.id,
        distance: worldDist,
        faceId: hit.faceId,
        hitPointWorld: hitWorld,
      };
    }
  }

  return best;
}

/**
 * Checks whether a 3D world point is unoccluded from `rayOrigin` across all visible
 * meshes in `scene` (or against `singleObj` if `scene` is not provided).
 * Returns false if another surface or object sits strictly closer along the line of sight.
 */
export function isWorldPointVisible(
  rayOrigin: Vec3,
  targetWorldPoint: Vec3,
  scene?: SceneGraph,
  singleObj?: SceneObject,
  tolerance = 3e-3,
  clipPlane: ClipPlaneUniform | null = null,
): boolean {
  if (isPointClippedByPlane(clipPlane, targetWorldPoint)) return false;

  const dx = targetWorldPoint.x - rayOrigin.x;
  const dy = targetWorldPoint.y - rayOrigin.y;
  const dz = targetWorldPoint.z - rayOrigin.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 1e-6) return false;

  const inv = 1 / dist;
  const ray: Ray = {
    origin: rayOrigin,
    direction: { x: dx * inv, y: dy * inv, z: dz * inv },
  };
  const limit = Math.max(0, dist - tolerance);

  if (scene) {
    const blocker = pickSceneObject(scene, ray, limit, clipPlane);
    return blocker === null;
  }

  if (singleObj && singleObj.isEffectivelyVisible() && singleObj.mesh) {
    const localRay = transformRayToLocal(ray, singleObj.transform.worldMatrix);
    const bvh = singleObj.getBvh();
    if (!localRay || !bvh) return true;
    const hit = bvh.raycast(localRay);
    if (!hit) return true;
    const hitWorld = mat4TransformPoint(vec3(), singleObj.transform.worldMatrix, hit.hitPoint);
    if (isPointClippedByPlane(clipPlane, hitWorld)) return true;
    const hDist = Math.hypot(
      hitWorld.x - rayOrigin.x,
      hitWorld.y - rayOrigin.y,
      hitWorld.z - rayOrigin.z,
    );
    return hDist >= limit;
  }

  return true;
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

function isEdgeVisibleAtPoint(
  rayOrigin: Vec3,
  worldA: Vec3,
  worldB: Vec3,
  t: number,
  scene?: SceneGraph,
  singleObj?: SceneObject,
  clipPlane: ClipPlaneUniform | null = null,
): boolean {
  const pt: Vec3 = {
    x: worldA.x + (worldB.x - worldA.x) * t,
    y: worldA.y + (worldB.y - worldA.y) * t,
    z: worldA.z + (worldB.z - worldA.z) * t,
  };
  return isWorldPointVisible(rayOrigin, pt, scene, singleObj, 3e-3, clipPlane);
}

/**
 * Picks a visible (unoccluded) vertex, edge, or face on the active SceneObject.
 * Occluded elements hidden behind another surface of the same object or behind
 * another object in `scene` are ignored.
 */
export function pickMeshElement(
  obj: SceneObject,
  mode: SelectionMode,
  worldRay: Ray,
  screenX: number,
  screenY: number,
  viewportWidth: number,
  viewportHeight: number,
  viewProjectionMatrix: Mat4,
  touchRadiusPx = 22,
  scene?: SceneGraph,
  clipPlane: ClipPlaneUniform | null = null,
): ElementPickResult | null {
  if (!obj.mesh || !obj.isEffectivelyVisible()) return null;

  if (mode === 'face') {
    if (scene) {
      const topHit = pickSceneObject(scene, worldRay, Infinity, clipPlane);
      if (!topHit || topHit.objectId !== obj.id) return null;
      return {
        mode: 'face',
        objectId: obj.id,
        elementId: topHit.faceId,
        distance: topHit.distance,
      };
    }

    const localRay = transformRayToLocal(worldRay, obj.transform.worldMatrix);
    const bvh = obj.getBvh();
    if (!localRay || !bvh) return null;

    const hit = bvh.raycast(localRay);
    if (!hit) return null;

    const hitWorld = mat4TransformPoint(vec3(), obj.transform.worldMatrix, hit.hitPoint);
    const worldDist = Math.hypot(
      hitWorld.x - worldRay.origin.x,
      hitWorld.y - worldRay.origin.y,
      hitWorld.z - worldRay.origin.z,
    );
    return {
      mode: 'face',
      objectId: obj.id,
      elementId: hit.faceId,
      distance: worldDist,
    };
  }

  const worldPt = vec3();

  if (mode === 'vertex') {
    const candidates: Array<{ id: EntityId; distPx: number; depth: number; world: Vec3 }> = [];

    for (const v of obj.mesh.vertices.values()) {
      mat4TransformPoint(worldPt, obj.transform.worldMatrix, v);
      const proj = projectWorldPoint(worldPt, viewProjectionMatrix, viewportWidth, viewportHeight);
      if (!proj.visible) continue;

      const distPx = Math.hypot(screenX - proj.x, screenY - proj.y);
      if (distPx > touchRadiusPx) continue;

      candidates.push({
        id: v.id,
        distPx,
        depth: proj.depth,
        world: { x: worldPt.x, y: worldPt.y, z: worldPt.z },
      });
    }

    candidates.sort((a, b) => a.distPx + a.depth * 2 - (b.distPx + b.depth * 2));

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (isWorldPointVisible(worldRay.origin, c.world, scene, obj, 3e-3, clipPlane)) {
        return {
          mode: 'vertex',
          objectId: obj.id,
          elementId: c.id,
          distance: c.depth,
        };
      }
    }
    return null;
  }

  if (mode === 'edge') {
    const candidates: Array<{
      id: EntityId;
      distPx: number;
      depth: number;
      u: number;
      worldA: Vec3;
      worldB: Vec3;
    }> = [];

    for (const edge of obj.mesh.edges.values()) {
      const he = obj.mesh.halfEdges.get(edge.halfEdgeId);
      if (!he) continue;
      const va = obj.mesh.vertices.get(he.originVertexId);
      const vb = obj.mesh.vertices.get(he.targetVertexId);
      if (!va || !vb) continue;

      const worldA = mat4TransformPoint(vec3(), obj.transform.worldMatrix, va);
      const worldB = mat4TransformPoint(vec3(), obj.transform.worldMatrix, vb);

      const projA = projectWorldPoint(worldA, viewProjectionMatrix, viewportWidth, viewportHeight);
      const projB = projectWorldPoint(worldB, viewProjectionMatrix, viewportWidth, viewportHeight);
      if (!projA.visible || !projB.visible) continue;

      const distPx = distPointToSegment2D(screenX, screenY, projA.x, projA.y, projB.x, projB.y);
      if (distPx > touchRadiusPx) continue;

      const u = closestParamOnSegment2D(screenX, screenY, projA.x, projA.y, projB.x, projB.y);
      const hitDepth = projA.depth + (projB.depth - projA.depth) * u;
      candidates.push({
        id: edge.id,
        distPx,
        depth: hitDepth,
        u,
        worldA,
        worldB,
      });
    }

    candidates.sort((a, b) => a.distPx + a.depth * 2 - (b.distPx + b.depth * 2));

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (isEdgeVisibleAtPoint(worldRay.origin, c.worldA, c.worldB, c.u, scene, obj, clipPlane)) {
        return {
          mode: 'edge',
          objectId: obj.id,
          elementId: c.id,
          distance: c.depth,
        };
      }
    }
    return null;
  }

  return null;
}

// ---------- 2D Box Selection Geometry Helpers ----------

function pointInRect(px: number, py: number, minX: number, minY: number, maxX: number, maxY: number): boolean {
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

/**
 * Liang-Barsky 2D segment-AABB clipping. Returns clipped parameter interval [t0, t1]
 * or null if the segment does not intersect the rectangle.
 */
function clipSegmentToRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number] | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;

  const checks: ReadonlyArray<[number, number]> = [
    [-dx, x0 - minX],
    [dx, maxX - x0],
    [-dy, y0 - minY],
    [dy, maxY - y0],
  ];

  for (let i = 0; i < 4; i++) {
    const p = checks[i][0];
    const q = checks[i][1];
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  return t0 <= t1 ? [t0, t1] : null;
}

function pointInPolygon2D(px: number, py: number, pts: ReadonlyArray<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonIntersectsRect(
  pts: ReadonlyArray<{ x: number; y: number }>,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  for (let i = 0; i < pts.length; i++) {
    if (pointInRect(pts[i].x, pts[i].y, minX, minY, maxX, maxY)) return true;
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (clipSegmentToRect(a.x, a.y, b.x, b.y, minX, minY, maxX, maxY) !== null) return true;
  }
  // Box may lie strictly inside a larger face
  if (
    pointInPolygon2D((minX + maxX) * 0.5, (minY + maxY) * 0.5, pts) ||
    pointInPolygon2D(minX, minY, pts)
  ) {
    return true;
  }
  return false;
}

/**
 * Selects visible (unoccluded) elements inside or crossing a 2D viewport rectangle:
 * - `crossing = false` (left-to-right Window): element must be completely inside the box
 * - `crossing = true` (right-to-left Crossing): element touches or overlaps the box
 */
export function pickElementsInBox(
  scene: SceneGraph,
  selectedObjectId: EntityId | null,
  mode: SelectionMode,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  viewportWidth: number,
  viewportHeight: number,
  viewProjectionMatrix: Mat4,
  cameraPosition: Vec3,
  clipPlane: ClipPlaneUniform | null = null,
): BoxSelectionResult {
  const minX = Math.min(startX, endX);
  const maxX = Math.max(startX, endX);
  const minY = Math.min(startY, endY);
  const maxY = Math.max(startY, endY);
  const crossing = endX < startX;

  if (mode === 'object') {
    const objects = scene.getAllObjects();
    let bestObjectId: EntityId | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < objects.length; i++) {
      const obj = objects[i];
      if (!obj.isEffectivelyVisible() || !obj.mesh || obj.mesh.vertexCount === 0) continue;

      let allInside = true;
      let anyVisibleInside = false;
      let minVertDist = Infinity;
      const worldVerts: Vec3[] = [];
      const projVerts: Array<{ x: number; y: number; visible: boolean }> = [];

      for (const v of obj.mesh.vertices.values()) {
        const w = mat4TransformPoint(vec3(), obj.transform.worldMatrix, v);
        const p = projectWorldPoint(w, viewProjectionMatrix, viewportWidth, viewportHeight);
        worldVerts.push(w);
        projVerts.push(p);

        if (!p.visible || !pointInRect(p.x, p.y, minX, minY, maxX, maxY)) {
          allInside = false;
        } else if (isWorldPointVisible(cameraPosition, w, scene, undefined, 3e-3, clipPlane)) {
          anyVisibleInside = true;
          const d = Math.hypot(
            w.x - cameraPosition.x,
            w.y - cameraPosition.y,
            w.z - cameraPosition.z,
          );
          if (d < minVertDist) minVertDist = d;
        }
      }

      let matched = false;
      if (!crossing) {
        matched = allInside && anyVisibleInside;
      } else {
        if (anyVisibleInside) {
          matched = true;
        } else {
          // Check visible edges crossing the selection box
          for (const edge of obj.mesh.edges.values()) {
            const he = obj.mesh.halfEdges.get(edge.halfEdgeId);
            if (!he) continue;
            const va = obj.mesh.vertices.get(he.originVertexId);
            const vb = obj.mesh.vertices.get(he.targetVertexId);
            if (!va || !vb) continue;
            const wa = mat4TransformPoint(vec3(), obj.transform.worldMatrix, va);
            const wb = mat4TransformPoint(vec3(), obj.transform.worldMatrix, vb);
            const pa = projectWorldPoint(wa, viewProjectionMatrix, viewportWidth, viewportHeight);
            const pb = projectWorldPoint(wb, viewProjectionMatrix, viewportWidth, viewportHeight);
            if (!pa.visible || !pb.visible) continue;
            const clip = clipSegmentToRect(pa.x, pa.y, pb.x, pb.y, minX, minY, maxX, maxY);
            if (!clip) continue;
            const midT = (clip[0] + clip[1]) * 0.5;
            if (isEdgeVisibleAtPoint(cameraPosition, wa, wb, midT, scene, undefined, clipPlane)) {
              matched = true;
              const mx = wa.x + (wb.x - wa.x) * midT;
              const my = wa.y + (wb.y - wa.y) * midT;
              const mz = wa.z + (wb.z - wa.z) * midT;
              const d = Math.hypot(
                mx - cameraPosition.x,
                my - cameraPosition.y,
                mz - cameraPosition.z,
              );
              if (d < minVertDist) minVertDist = d;
              break;
            }
          }
          // Check box center raycast hitting the object directly
          if (!matched) {
            const centerRay = screenPointToWorldRay(
              (minX + maxX) * 0.5,
              (minY + maxY) * 0.5,
              viewportWidth,
              viewportHeight,
              viewProjectionMatrix,
            );
            const hit = pickSceneObject(scene, centerRay, Infinity, clipPlane);
            if (hit && hit.objectId === obj.id) {
              matched = true;
              minVertDist = hit.distance;
            }
          }
        }
      }

      if (matched && minVertDist < bestDist) {
        bestDist = minVertDist;
        bestObjectId = obj.id;
      }
      void worldVerts;
      void projVerts;
    }

    return {
      mode: 'object',
      objectId: bestObjectId,
      elementIds: bestObjectId !== null ? [bestObjectId] : [],
    };
  }

  if (selectedObjectId === null) {
    return { mode, objectId: null, elementIds: [] };
  }
  const obj = scene.getObject(selectedObjectId);
  if (!obj || !obj.isEffectivelyVisible() || !obj.mesh) {
    return { mode, objectId: selectedObjectId, elementIds: [] };
  }

  const selectedIds: EntityId[] = [];
  const worldPt = vec3();

  if (mode === 'vertex') {
    for (const v of obj.mesh.vertices.values()) {
      mat4TransformPoint(worldPt, obj.transform.worldMatrix, v);
      const proj = projectWorldPoint(worldPt, viewProjectionMatrix, viewportWidth, viewportHeight);
      if (!proj.visible) continue;
      if (!pointInRect(proj.x, proj.y, minX, minY, maxX, maxY)) continue;
      if (isWorldPointVisible(cameraPosition, worldPt, scene, obj, 3e-3, clipPlane)) {
        selectedIds.push(v.id);
      }
    }
    return { mode, objectId: obj.id, elementIds: selectedIds };
  }

  if (mode === 'edge') {
    for (const edge of obj.mesh.edges.values()) {
      const he = obj.mesh.halfEdges.get(edge.halfEdgeId);
      if (!he) continue;
      const va = obj.mesh.vertices.get(he.originVertexId);
      const vb = obj.mesh.vertices.get(he.targetVertexId);
      if (!va || !vb) continue;

      const worldA = mat4TransformPoint(vec3(), obj.transform.worldMatrix, va);
      const worldB = mat4TransformPoint(vec3(), obj.transform.worldMatrix, vb);
      const projA = projectWorldPoint(worldA, viewProjectionMatrix, viewportWidth, viewportHeight);
      const projB = projectWorldPoint(worldB, viewProjectionMatrix, viewportWidth, viewportHeight);
      if (!projA.visible || !projB.visible) continue;

      if (!crossing) {
        if (
          !pointInRect(projA.x, projA.y, minX, minY, maxX, maxY) ||
          !pointInRect(projB.x, projB.y, minX, minY, maxX, maxY)
        ) {
          continue;
        }
        const visible =
          isEdgeVisibleAtPoint(cameraPosition, worldA, worldB, 0.5, scene, obj, clipPlane) ||
          (isEdgeVisibleAtPoint(cameraPosition, worldA, worldB, 0.15, scene, obj, clipPlane) &&
            isEdgeVisibleAtPoint(cameraPosition, worldA, worldB, 0.85, scene, obj, clipPlane));
        if (visible) selectedIds.push(edge.id);
      } else {
        const clip = clipSegmentToRect(projA.x, projA.y, projB.x, projB.y, minX, minY, maxX, maxY);
        if (!clip) continue;
        const [t0, t1] = clip;
        const midT = (t0 + t1) * 0.5;
        const visible =
          isEdgeVisibleAtPoint(cameraPosition, worldA, worldB, midT, scene, obj, clipPlane) ||
          isEdgeVisibleAtPoint(cameraPosition, worldA, worldB, t0, scene, obj, clipPlane) ||
          isEdgeVisibleAtPoint(cameraPosition, worldA, worldB, t1, scene, obj, clipPlane);
        if (visible) selectedIds.push(edge.id);
      }
    }
    return { mode, objectId: obj.id, elementIds: selectedIds };
  }

  if (mode === 'face') {
    for (const face of obj.mesh.faces.values()) {
      const verts = obj.mesh.getFaceVertices(face.id);
      if (verts.length < 3) continue;

      const worldVerts: Vec3[] = [];
      const projVerts: Array<{ x: number; y: number }> = [];
      let allVisibleProj = true;
      let cx = 0;
      let cy = 0;
      let cz = 0;

      for (let i = 0; i < verts.length; i++) {
        const w = mat4TransformPoint(vec3(), obj.transform.worldMatrix, verts[i]);
        const p = projectWorldPoint(w, viewProjectionMatrix, viewportWidth, viewportHeight);
        if (!p.visible) {
          allVisibleProj = false;
          break;
        }
        worldVerts.push(w);
        projVerts.push({ x: p.x, y: p.y });
        cx += w.x;
        cy += w.y;
        cz += w.z;
      }
      if (!allVisibleProj) continue;

      const centroid: Vec3 = {
        x: cx / verts.length,
        y: cy / verts.length,
        z: cz / verts.length,
      };

      if (!crossing) {
        let allInRect = true;
        for (let i = 0; i < projVerts.length; i++) {
          if (!pointInRect(projVerts[i].x, projVerts[i].y, minX, minY, maxX, maxY)) {
            allInRect = false;
            break;
          }
        }
        if (!allInRect) continue;

        let faceVisible = isWorldPointVisible(cameraPosition, centroid, scene, obj, 3e-3, clipPlane);
        if (!faceVisible) {
          for (let i = 0; i < worldVerts.length; i++) {
            const sample = {
              x: centroid.x + (worldVerts[i].x - centroid.x) * 0.65,
              y: centroid.y + (worldVerts[i].y - centroid.y) * 0.65,
              z: centroid.z + (worldVerts[i].z - centroid.z) * 0.65,
            };
            if (isWorldPointVisible(cameraPosition, sample, scene, obj, 3e-3, clipPlane)) {
              faceVisible = true;
              break;
            }
          }
        }
        if (faceVisible) selectedIds.push(face.id);
      } else {
        if (!polygonIntersectsRect(projVerts, minX, minY, maxX, maxY)) continue;

        let faceVisible = isWorldPointVisible(cameraPosition, centroid, scene, obj, 3e-3, clipPlane);
        if (!faceVisible) {
          for (let i = 0; i < worldVerts.length; i++) {
            const p = projVerts[i];
            if (
              pointInRect(p.x, p.y, minX, minY, maxX, maxY) &&
              isWorldPointVisible(cameraPosition, worldVerts[i], scene, obj, 3e-3, clipPlane)
            ) {
              faceVisible = true;
              break;
            }
          }
        }
        if (!faceVisible) {
          // Sample ray from inside selection box intersection
          const centerRay = screenPointToWorldRay(
            Math.max(minX, Math.min(maxX, (minX + maxX) * 0.5)),
            Math.max(minY, Math.min(maxY, (minY + maxY) * 0.5)),
            viewportWidth,
            viewportHeight,
            viewProjectionMatrix,
          );
          const topHit = pickSceneObject(scene, centerRay, Infinity, clipPlane);
          if (topHit && topHit.objectId === obj.id && topHit.faceId === face.id) {
            faceVisible = true;
          }
        }
        if (faceVisible) selectedIds.push(face.id);
      }
    }
    return { mode, objectId: obj.id, elementIds: selectedIds };
  }

  return { mode, objectId: selectedObjectId, elementIds: [] };
}
