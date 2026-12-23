import { globalObjectIdGenerator } from '../id';
import {
  eulerXYZFromRotationMatrix,
  mat4Create,
  mat4FromAxisAngle,
  mat4RotationFromEulerXYZ,
  mat4TransformPoint,
  composeAxisRotationEuler,
} from '../math/mat4';
import { vec3, vec3Add, vec3Sub, type Vec3 } from '../math/vec3';
import { HalfEdgeMesh } from '../mesh/halfEdge';
import { clonePrimitiveParams } from '../mesh/primitives';
import { cloneMaterial } from '../scene/material';
import { SceneObject } from '../scene/sceneObject';

/**
 * Pure Archicad-inspired copy, mirror, and multiply (array/radial/spiral/matrix)
 * operations. Zero React/DOM dependencies so all math is unit-testable in Node.
 */

export type MirrorAxis = 'x' | 'y' | 'z';
export type MirrorPlaneOrigin = 'center' | 'origin' | 'custom';
export type MultiplyDistributionMode = 'drag' | 'rotate' | 'elevate' | 'matrix';
export type MultiplyDistributionMethod = 'increment' | 'spread';
export type RotateCenterMode = 'origin' | 'object' | 'custom';

export const MAX_LINEAR_COPIES = 60;
export const MAX_MATRIX_TOTAL_COPIES = 124;

export interface CopyWithOffsetOptions {
  count: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  groupResult: boolean;
}

export interface MirrorOptions {
  axis: MirrorAxis;
  planeOrigin: MirrorPlaneOrigin;
  planeCoord: number;
  mirrorCopy: boolean;
  groupResult?: boolean;
}

export interface MultiplyOptions {
  mode: MultiplyDistributionMode;
  method: MultiplyDistributionMethod;
  /** Number of copies (excluding source) for drag / rotate / elevate. */
  count: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  /** Rotation axis for rotate / elevate modes (default 'y' vertical). */
  axis: MirrorAxis;
  /** Step angle (increment) or total arc angle (spread) in degrees. */
  angleDeg: number;
  rotateCenter: RotateCenterMode;
  centerX: number;
  centerY: number;
  centerZ: number;
  /** Whether rotated/spiral copies also rotate around the axis (Archicad option). */
  rotateObjects: boolean;
  /** Vertical rise per copy (increment) or total rise (spread) in elevate/spiral mode. */
  elevateStepY: number;
  /** Grid counts (including source) for matrix mode. */
  countX: number;
  countY: number;
  countZ: number;
  stepX: number;
  stepY: number;
  stepZ: number;
  groupResult: boolean;
}

export interface ComputedCopyPlacement {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export const DEFAULT_MULTIPLY_OPTIONS: MultiplyOptions = {
  mode: 'drag',
  method: 'increment',
  count: 4,
  offsetX: 2.2,
  offsetY: 0,
  offsetZ: 0,
  axis: 'y',
  angleDeg: 45,
  rotateCenter: 'origin',
  centerX: 0,
  centerY: 0,
  centerZ: 0,
  rotateObjects: true,
  elevateStepY: 0.6,
  countX: 3,
  countY: 1,
  countZ: 3,
  stepX: 2.2,
  stepY: 2.0,
  stepZ: 2.2,
  groupResult: false,
};

function axisUnitVector(axis: MirrorAxis): Vec3 {
  if (axis === 'x') return vec3(1, 0, 0);
  if (axis === 'y') return vec3(0, 1, 0);
  return vec3(0, 0, 1);
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function getAxisCoord(v: Vec3, axis: MirrorAxis): number {
  if (axis === 'x') return v.x;
  if (axis === 'y') return v.y;
  return v.z;
}

export function mirrorPositionAcrossAxis(
  pos: Vec3,
  axis: MirrorAxis,
  planeCoord: number,
): Vec3 {
  return {
    x: axis === 'x' ? 2 * planeCoord - pos.x : pos.x,
    y: axis === 'y' ? 2 * planeCoord - pos.y : pos.y,
    z: axis === 'z' ? 2 * planeCoord - pos.z : pos.z,
  };
}

/**
 * Computes the exact proper rotation Euler angles obtained by conjugating
 * rotation matrix Q with reflection R_axis: Q' = R_axis * Q * R_axis.
 * det(Q') = (+1), so scale stays strictly positive when paired with mirrorHalfEdgeMesh.
 */
export function mirrorEulerAcrossAxis(euler: Vec3, axis: MirrorAxis): Vec3 {
  const q = mat4RotationFromEulerXYZ(mat4Create(), euler);
  const sX = axis === 'x' ? -1 : 1;
  const sY = axis === 'y' ? -1 : 1;
  const sZ = axis === 'z' ? -1 : 1;
  const signs = [sX, sY, sZ];

  const conj = mat4Create();
  // column-major: entry (row r, col c) is at index c * 4 + r
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      conj[c * 4 + r] = signs[r] * q[c * 4 + r] * signs[c];
    }
  }
  conj[15] = 1;
  return eulerXYZFromRotationMatrix(conj);
}

/**
 * Builds a reflected copy of a HalfEdgeMesh along a local axis while reversing
 * every face loop winding so outward normals and backface culling stay correct.
 * Preserves vertex IDs, face IDs, and smooth shading flags.
 */
export function mirrorHalfEdgeMesh(
  source: HalfEdgeMesh,
  axis: MirrorAxis,
): HalfEdgeMesh {
  const mirrored = new HalfEdgeMesh();

  for (const v of source.vertices.values()) {
    const x = axis === 'x' ? -v.x : v.x;
    const y = axis === 'y' ? -v.y : v.y;
    const z = axis === 'z' ? -v.z : v.z;
    mirrored.addVertex(x, y, z, v.id);
  }

  for (const f of source.faces.values()) {
    const vertIds = source.getFaceVertexIds(f.id);
    if (vertIds.length < 3) continue;
    vertIds.reverse();
    mirrored.addFace(vertIds, f.smooth, f.id);
  }

  mirrored.recomputeBounds();
  mirrored.recomputeNormals();
  return mirrored;
}

export function mirrorHalfEdgeMeshInPlace(
  mesh: HalfEdgeMesh,
  axis: MirrorAxis,
): void {
  const mirrored = mirrorHalfEdgeMesh(mesh, axis);
  mesh.restoreSnapshot(mirrored.captureSnapshot());
}

/**
 * Deeply clones a SceneObject (and its child subtree for groups), allocating
 * brand-new stable object/material IDs while preserving full half-edge topology.
 */
export function cloneSceneObjectTree(
  source: SceneObject,
  options?: {
    name?: string;
    nameSuffix?: string;
    positionOverride?: Vec3;
    rotationOverride?: Vec3;
    scaleOverride?: Vec3;
    offset?: Vec3;
    mirrorAxis?: MirrorAxis;
  },
): SceneObject {
  const cloneNode = (node: SceneObject, isRoot: boolean): SceneObject => {
    const id = globalObjectIdGenerator.next();
    let clonedMesh: HalfEdgeMesh | null = null;
    if (node.mesh) {
      if (options?.mirrorAxis) {
        clonedMesh = mirrorHalfEdgeMesh(node.mesh, options.mirrorAxis);
      } else {
        clonedMesh = new HalfEdgeMesh();
        clonedMesh.restoreSnapshot(node.mesh.captureSnapshot());
      }
    }

    const mat = cloneMaterial(node.material);
    const clonedMat = { ...mat, id };
    const name = isRoot
      ? options?.name ??
        (options?.nameSuffix ? `${node.name} ${options.nameSuffix}` : `${node.name} (копия)`)
      : node.name;

    const copy = new SceneObject(
      id,
      name,
      clonedMesh,
      node.primitiveType,
      clonedMat,
      clonePrimitiveParams(node.primitiveParams),
    );
    copy.geometryModified = node.geometryModified || Boolean(options?.mirrorAxis);
    copy.visible = node.visible;

    if (isRoot && options?.positionOverride) {
      copy.transform.setPosition(
        options.positionOverride.x,
        options.positionOverride.y,
        options.positionOverride.z,
      );
    } else if (options?.mirrorAxis && !isRoot) {
      const mp = mirrorPositionAcrossAxis(node.transform.position, options.mirrorAxis, 0);
      copy.transform.setPosition(mp.x, mp.y, mp.z);
    } else {
      const dx = isRoot && options?.offset ? options.offset.x : 0;
      const dy = isRoot && options?.offset ? options.offset.y : 0;
      const dz = isRoot && options?.offset ? options.offset.z : 0;
      copy.transform.setPosition(
        node.transform.position.x + dx,
        node.transform.position.y + dy,
        node.transform.position.z + dz,
      );
    }

    if (isRoot && options?.rotationOverride) {
      copy.transform.setRotation(
        options.rotationOverride.x,
        options.rotationOverride.y,
        options.rotationOverride.z,
      );
    } else if (options?.mirrorAxis) {
      const mr = mirrorEulerAcrossAxis(node.transform.rotation, options.mirrorAxis);
      copy.transform.setRotation(mr.x, mr.y, mr.z);
    } else {
      copy.transform.setRotation(
        node.transform.rotation.x,
        node.transform.rotation.y,
        node.transform.rotation.z,
      );
    }

    if (isRoot && options?.scaleOverride) {
      copy.transform.setScale(
        options.scaleOverride.x,
        options.scaleOverride.y,
        options.scaleOverride.z,
      );
    } else {
      copy.transform.setScale(
        Math.abs(node.transform.scale.x),
        Math.abs(node.transform.scale.y),
        Math.abs(node.transform.scale.z),
      );
    }

    for (const child of node.children) {
      copy.addChild(cloneNode(child, false));
    }

    return copy;
  };

  return cloneNode(source, true);
}

/**
 * Resolves the world/parent-space plane coordinate for mirroring.
 */
export function resolveMirrorPlaneCoord(
  sourcePos: Vec3,
  options: Pick<MirrorOptions, 'axis' | 'planeOrigin' | 'planeCoord'>,
): number {
  if (options.planeOrigin === 'origin') return 0;
  if (options.planeOrigin === 'custom') {
    return Number.isFinite(options.planeCoord) ? options.planeCoord : 0;
  }
  return getAxisCoord(sourcePos, options.axis);
}

/**
 * Creates a geometrically exact mirrored copy of a SceneObject or group across `axis = planeCoord`.
 */
export function createMirroredObjectCopy(
  source: SceneObject,
  axis: MirrorAxis,
  planeCoord: number,
  nameSuffix?: string,
): SceneObject {
  const mirroredPos = mirrorPositionAcrossAxis(source.transform.position, axis, planeCoord);
  const mirroredRot = mirrorEulerAcrossAxis(source.transform.rotation, axis);
  const axisLabel = axis.toUpperCase();
  return cloneSceneObjectTree(source, {
    nameSuffix: nameSuffix ?? `(зеркало ${axisLabel})`,
    positionOverride: mirroredPos,
    rotationOverride: mirroredRot,
    mirrorAxis: axis,
  });
}

/**
 * Mirrors an existing SceneObject or group subtree in place across `axis = planeCoord`.
 */
export function mirrorObjectTreeInPlace(
  node: SceneObject,
  axis: MirrorAxis,
  planeCoord: number,
  isRoot = true,
): void {
  const effectivePlane = isRoot ? planeCoord : 0;
  const mp = mirrorPositionAcrossAxis(node.transform.position, axis, effectivePlane);
  const mr = mirrorEulerAcrossAxis(node.transform.rotation, axis);
  node.transform.setPosition(mp.x, mp.y, mp.z);
  node.transform.setRotation(mr.x, mr.y, mr.z);
  node.transform.setScale(
    Math.abs(node.transform.scale.x),
    Math.abs(node.transform.scale.y),
    Math.abs(node.transform.scale.z),
  );
  if (node.mesh) {
    mirrorHalfEdgeMeshInPlace(node.mesh, axis);
    node.geometryModified = true;
    node.updateWorldMatrices(true);
  }
  for (const child of node.children) {
    mirrorObjectTreeInPlace(child, axis, 0, false);
  }
}

/**
 * Creates an in-memory clipboard clone detached from the live SceneGraph.
 */
export function createClipboardSnapshot(source: SceneObject): SceneObject {
  return cloneSceneObjectTree(source, {
    name: source.name,
  });
}

/**
 * Instantiates a fresh SceneObject from a clipboard snapshot with optional offset.
 */
export function instantiateClipboardSnapshot(
  snapshot: SceneObject,
  offset: Vec3 = vec3(1.2, 0, 0.6),
): SceneObject {
  return cloneSceneObjectTree(snapshot, {
    nameSuffix: '(вставка)',
    offset,
  });
}

/**
 * Estimates how many new objects a Multiply operation will generate.
 */
export function estimateMultiplyCount(options: MultiplyOptions): number {
  if (options.mode === 'matrix') {
    const cx = clampInt(options.countX, 1, 20);
    const cy = clampInt(options.countY, 1, 20);
    const cz = clampInt(options.countZ, 1, 20);
    return Math.min(MAX_MATRIX_TOTAL_COPIES, Math.max(0, cx * cy * cz - 1));
  }
  return clampInt(options.count, 1, MAX_LINEAR_COPIES);
}

/**
 * Computes exact positions, rotations, and scales for every copy in an Archicad
 * Multiply operation (drag / rotate / elevate-spiral / matrix).
 */
export function computeMultiplyPlacements(
  sourcePos: Vec3,
  sourceRot: Vec3,
  sourceScale: Vec3,
  options: MultiplyOptions,
): ComputedCopyPlacement[] {
  const placements: ComputedCopyPlacement[] = [];

  if (options.mode === 'drag') {
    const n = clampInt(options.count, 1, MAX_LINEAR_COPIES);
    const dx = Number.isFinite(options.offsetX) ? options.offsetX : 0;
    const dy = Number.isFinite(options.offsetY) ? options.offsetY : 0;
    const dz = Number.isFinite(options.offsetZ) ? options.offsetZ : 0;

    for (let i = 1; i <= n; i++) {
      const t = options.method === 'spread' ? i / n : i;
      placements.push({
        position: vec3(
          sourcePos.x + dx * t,
          sourcePos.y + dy * t,
          sourcePos.z + dz * t,
        ),
        rotation: { ...sourceRot },
        scale: { ...sourceScale },
      });
    }
    return placements;
  }

  if (options.mode === 'rotate' || options.mode === 'elevate') {
    const n = clampInt(options.count, 1, MAX_LINEAR_COPIES);
    const axisVec = axisUnitVector(options.axis);
    const angleDeg = Number.isFinite(options.angleDeg) ? options.angleDeg : 0;
    const isFullCircleSpread =
      options.mode === 'rotate' &&
      options.method === 'spread' &&
      Math.abs(Math.abs(angleDeg) - 360) < 0.01;
    const rise =
      options.mode === 'elevate' && Number.isFinite(options.elevateStepY)
        ? options.elevateStepY
        : 0;

    const pivot =
      options.rotateCenter === 'origin'
        ? vec3(0, 0, 0)
        : options.rotateCenter === 'object'
          ? { ...sourcePos }
          : vec3(
              Number.isFinite(options.centerX) ? options.centerX : 0,
              Number.isFinite(options.centerY) ? options.centerY : 0,
              Number.isFinite(options.centerZ) ? options.centerZ : 0,
            );

    const rel = vec3Sub(vec3(), sourcePos, pivot);
    const rotMat = mat4Create();

    for (let i = 1; i <= n; i++) {
      const deg =
        options.method === 'spread'
          ? isFullCircleSpread
            ? (angleDeg * i) / (n + 1)
            : (angleDeg * i) / n
          : angleDeg * i;
      const rad = (deg * Math.PI) / 180;
      mat4FromAxisAngle(rotMat, axisVec, rad);
      const rotatedRel = mat4TransformPoint(vec3(), rotMat, rel);
      const pos = vec3Add(vec3(), pivot, rotatedRel);
      if (rise !== 0) {
        pos.y += options.method === 'spread' ? (rise * i) / n : rise * i;
      }
      const rot = options.rotateObjects
        ? composeAxisRotationEuler(sourceRot, axisVec, rad)
        : { ...sourceRot };

      placements.push({
        position: pos,
        rotation: rot,
        scale: { ...sourceScale },
      });
    }
    return placements;
  }

  // Matrix (3D rectangular array)
  const cx = clampInt(options.countX, 1, 20);
  const cy = clampInt(options.countY, 1, 20);
  const cz = clampInt(options.countZ, 1, 20);
  const sx = Number.isFinite(options.stepX) ? options.stepX : 0;
  const sy = Number.isFinite(options.stepY) ? options.stepY : 0;
  const sz = Number.isFinite(options.stepZ) ? options.stepZ : 0;

  for (let iy = 0; iy < cy; iy++) {
    for (let iz = 0; iz < cz; iz++) {
      for (let ix = 0; ix < cx; ix++) {
        if (ix === 0 && iy === 0 && iz === 0) continue;
        if (placements.length >= MAX_MATRIX_TOTAL_COPIES) {
          return placements;
        }
        placements.push({
          position: vec3(
            sourcePos.x + ix * sx,
            sourcePos.y + iy * sy,
            sourcePos.z + iz * sz,
          ),
          rotation: { ...sourceRot },
          scale: { ...sourceScale },
        });
      }
    }
  }
  return placements;
}

/**
 * Generates cloned SceneObjects for every computed placement in a Multiply run.
 */
export function buildMultipliedObjects(
  source: SceneObject,
  options: MultiplyOptions,
): SceneObject[] {
  const placements = computeMultiplyPlacements(
    source.transform.position,
    source.transform.rotation,
    source.transform.scale,
    options,
  );
  return placements.map((p, idx) =>
    cloneSceneObjectTree(source, {
      name: `${source.name} #${idx + 2}`,
      positionOverride: p.position,
      rotationOverride: p.rotation,
      scaleOverride: p.scale,
    }),
  );
}
