import type { Mat4 } from '../math/mat4';
import {
  vec3,
  vec3Cross,
  vec3Dot,
  vec3Normalize,
  vec3Sub,
  type Vec3,
} from '../math/vec3';
import type { Ray } from '../spatial/bvh';

/**
 * Pure 3D math for Transform Gizmos (Translate, Rotate, Scale):
 * - Transform orientation space ('auto' | 'local' | 'world')
 * - Screen-invariant sizing
 * - Screen-space hit testing for oriented X / Y / Z axes, rotation rings, and center handle
 * - Ray-axis closest-point calculation for Translate & Scale
 * - Ray-plane angular delta & screen-tangent fallback for Rotate
 */

export type GizmoMode = 'translate' | 'rotate' | 'scale';
export type GizmoAxis = 'x' | 'y' | 'z' | 'center';
export type TransformSpace = 'auto' | 'local' | 'world';
export type ResolvedTransformSpace = 'local' | 'world';

export interface GizmoBasis {
  x: Vec3;
  y: Vec3;
  z: Vec3;
}

export interface ProjectedPoint {
  x: number; // CSS px
  y: number; // CSS px
  depth: number; // NDC z
  visible: boolean;
}

export const WORLD_GIZMO_BASIS: GizmoBasis = {
  x: { x: 1, y: 0, z: 0 },
  y: { x: 0, y: 1, z: 0 },
  z: { x: 0, y: 0, z: 1 },
};

export function resolveTransformSpace(
  space: TransformSpace,
  gizmoMode: GizmoMode,
): ResolvedTransformSpace {
  if (space === 'local' || space === 'world') {
    return space;
  }
  // Auto: Translate uses World axes; Rotate & Scale follow object's Local axes
  return gizmoMode === 'translate' ? 'world' : 'local';
}

export function getGizmoAxisVector(
  axis: 'x' | 'y' | 'z',
  basis: GizmoBasis = WORLD_GIZMO_BASIS,
): Vec3 {
  return basis[axis];
}

/**
 * Extracts orthonormal right-handed X/Y/Z unit basis vectors from a world matrix.
 * Falls back cleanly to world basis if matrix scale is degenerate.
 */
export function extractBasisFromWorldMatrix(worldMatrix: Mat4): GizmoBasis {
  const xLen = Math.hypot(worldMatrix[0], worldMatrix[1], worldMatrix[2]);
  const yLen = Math.hypot(worldMatrix[4], worldMatrix[5], worldMatrix[6]);
  const zLen = Math.hypot(worldMatrix[8], worldMatrix[9], worldMatrix[10]);

  if (xLen < 1e-6 || yLen < 1e-6 || zLen < 1e-6) {
    return WORLD_GIZMO_BASIS;
  }

  return {
    x: { x: worldMatrix[0] / xLen, y: worldMatrix[1] / xLen, z: worldMatrix[2] / xLen },
    y: { x: worldMatrix[4] / yLen, y: worldMatrix[5] / yLen, z: worldMatrix[6] / yLen },
    z: { x: worldMatrix[8] / zLen, y: worldMatrix[9] / zLen, z: worldMatrix[10] / zLen },
  };
}

export function resolveGizmoBasis(
  space: TransformSpace,
  gizmoMode: GizmoMode,
  objectWorldMatrix: Mat4 | null,
): GizmoBasis {
  if (resolveTransformSpace(space, gizmoMode) === 'world' || !objectWorldMatrix) {
    return WORLD_GIZMO_BASIS;
  }
  return extractBasisFromWorldMatrix(objectWorldMatrix);
}

/**
 * Computes world-space gizmo radius so handles span roughly consistent screen pixels
 * regardless of zoom distance.
 */
export function computeGizmoWorldSize(
  pivotWorld: Vec3,
  cameraPos: Vec3,
  fovYRadians: number,
  sizeScale = 1.0,
): number {
  const dx = pivotWorld.x - cameraPos.x;
  const dy = pivotWorld.y - cameraPos.y;
  const dz = pivotWorld.z - cameraPos.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const tanHalf = Math.tan(fovYRadians * 0.5);
  return Math.max(0.25, dist * tanHalf * 0.24 * sizeScale);
}

export function projectWorldPoint(
  p: Vec3,
  vp: Mat4,
  viewportWidth: number,
  viewportHeight: number,
): ProjectedPoint {
  const cx = vp[0] * p.x + vp[4] * p.y + vp[8] * p.z + vp[12];
  const cy = vp[1] * p.x + vp[5] * p.y + vp[9] * p.z + vp[13];
  const cz = vp[2] * p.x + vp[6] * p.y + vp[10] * p.z + vp[14];
  const cw = vp[3] * p.x + vp[7] * p.y + vp[11] * p.z + vp[15];

  if (cw <= 1e-5) {
    return { x: 0, y: 0, depth: 2, visible: false };
  }

  const invW = 1 / cw;
  const ndcX = cx * invW;
  const ndcY = cy * invW;
  const ndcZ = cz * invW;

  return {
    x: (ndcX * 0.5 + 0.5) * viewportWidth,
    y: (0.5 - ndcY * 0.5) * viewportHeight,
    depth: ndcZ,
    visible: ndcZ >= -1.2 && ndcZ <= 1.2,
  };
}

export function distPointToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * vx + (py - ay) * vy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = ax + t * vx;
  const projY = ay + t * vy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Hit-tests the oriented 3D transform gizmo in screen pixels (generous touch radius).
 */
export function hitTestGizmo(
  screenX: number,
  screenY: number,
  pivotWorld: Vec3,
  gizmoScale: number,
  mode: GizmoMode,
  vp: Mat4,
  viewportWidth: number,
  viewportHeight: number,
  hitRadiusPx = 22,
  basis: GizmoBasis = WORLD_GIZMO_BASIS,
): GizmoAxis | null {
  const centerProj = projectWorldPoint(pivotWorld, vp, viewportWidth, viewportHeight);
  if (!centerProj.visible) return null;

  // Center free-handle check (for translate & uniform scale)
  if (mode !== 'rotate') {
    const dCenter = Math.hypot(screenX - centerProj.x, screenY - centerProj.y);
    if (dCenter <= hitRadiusPx * 0.85) {
      return 'center';
    }
  }

  let bestAxis: GizmoAxis | null = null;
  let bestDist = hitRadiusPx;

  const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];

  if (mode === 'translate' || mode === 'scale') {
    for (let i = 0; i < axes.length; i++) {
      const axis = axes[i];
      const dir = basis[axis];
      const tip: Vec3 = {
        x: pivotWorld.x + dir.x * gizmoScale,
        y: pivotWorld.y + dir.y * gizmoScale,
        z: pivotWorld.z + dir.z * gizmoScale,
      };
      const tipProj = projectWorldPoint(tip, vp, viewportWidth, viewportHeight);
      if (!tipProj.visible) continue;

      const d = distPointToSegment2D(
        screenX,
        screenY,
        centerProj.x,
        centerProj.y,
        tipProj.x,
        tipProj.y,
      );
      if (d < bestDist) {
        bestDist = d;
        bestAxis = axis;
      }
    }
    return bestAxis;
  }

  // Rotate mode: sample 32 segments per oriented ring
  const segments = 32;
  const ringRadius = gizmoScale * 0.88;

  for (let i = 0; i < axes.length; i++) {
    const axis = axes[i];
    const u = axis === 'x' ? basis.y : basis.x;
    const v = axis === 'z' ? basis.y : basis.z;
    let prevProj: ProjectedPoint | null = null;

    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const cosA = Math.cos(a) * ringRadius;
      const sinA = Math.sin(a) * ringRadius;

      const pt: Vec3 = {
        x: pivotWorld.x + u.x * cosA + v.x * sinA,
        y: pivotWorld.y + u.y * cosA + v.y * sinA,
        z: pivotWorld.z + u.z * cosA + v.z * sinA,
      };

      const proj = projectWorldPoint(pt, vp, viewportWidth, viewportHeight);
      if (prevProj && prevProj.visible && proj.visible) {
        const d = distPointToSegment2D(
          screenX,
          screenY,
          prevProj.x,
          prevProj.y,
          proj.x,
          proj.y,
        );
        if (d < bestDist) {
          bestDist = d;
          bestAxis = axis;
        }
      }
      prevProj = proj;
    }
  }

  return bestAxis;
}

/**
 * Finds the scalar parameter t along line (origin + t * dir) closest to the given ray.
 * Used for smooth 3D axis dragging in Translate and Scale modes.
 */
export function closestParameterOnAxis(
  axisOrigin: Vec3,
  axisDir: Vec3,
  ray: Ray,
): number | null {
  const w0 = vec3Sub(vec3(), axisOrigin, ray.origin);
  const a = vec3Dot(axisDir, axisDir);
  const b = vec3Dot(axisDir, ray.direction);
  const c = vec3Dot(ray.direction, ray.direction);
  const d = vec3Dot(axisDir, w0);
  const e = vec3Dot(ray.direction, w0);

  const denom = a * c - b * b;
  if (Math.abs(denom) < 1e-5) {
    return null;
  }
  return (b * e - c * d) / denom;
}

/**
 * Intersects a ray with a plane defined by (planePoint, planeNormal).
 */
export function intersectRayPlane(
  ray: Ray,
  planePoint: Vec3,
  planeNormal: Vec3,
): Vec3 | null {
  const denom = vec3Dot(ray.direction, planeNormal);
  if (Math.abs(denom) < 1e-5) return null;
  const diff = vec3Sub(vec3(), planePoint, ray.origin);
  const t = vec3Dot(diff, planeNormal) / denom;
  if (t < 0) return null;
  return {
    x: ray.origin.x + ray.direction.x * t,
    y: ray.origin.y + ray.direction.y * t,
    z: ray.origin.z + ray.direction.z * t,
  };
}

/**
 * Computes signed rotation angle delta around `axisDir` between two world points on the axis plane.
 */
export function computeSignedAngleDelta(
  pivot: Vec3,
  axisDir: Vec3,
  startPointOnPlane: Vec3,
  currentPointOnPlane: Vec3,
): number {
  const v0 = vec3Normalize(vec3(), vec3Sub(vec3(), startPointOnPlane, pivot));
  const v1 = vec3Normalize(vec3(), vec3Sub(vec3(), currentPointOnPlane, pivot));
  const cross = vec3Cross(vec3(), v0, v1);
  const sinA = vec3Dot(cross, axisDir);
  const cosA = Math.max(-1, Math.min(1, vec3Dot(v0, v1)));
  return Math.atan2(sinA, cosA);
}

/**
 * Computes screen-space tangent vector (unit 2D direction) for positive rotation around `axisDir`
 * at `grabPoint`, used when viewing a rotation ring nearly edge-on.
 */
export function computeScreenRotationTangent(
  pivot: Vec3,
  axisDir: Vec3,
  grabPoint: Vec3,
  vp: Mat4,
  viewportWidth: number,
  viewportHeight: number,
): { tx: number; ty: number } {
  const r = vec3Sub(vec3(), grabPoint, pivot);
  const tangent = vec3Cross(vec3(), axisDir, r);
  const tLen = Math.hypot(tangent.x, tangent.y, tangent.z);
  if (tLen < 1e-5) {
    // Fallback tangent perpendicular to axisDir
    const fallback =
      Math.abs(axisDir.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0);
    vec3Cross(tangent, axisDir, fallback);
    vec3Normalize(tangent, tangent);
  } else {
    tangent.x /= tLen;
    tangent.y /= tLen;
    tangent.z /= tLen;
  }

  const p0 = projectWorldPoint(grabPoint, vp, viewportWidth, viewportHeight);
  const p1 = projectWorldPoint(
    {
      x: grabPoint.x + tangent.x * 0.25,
      y: grabPoint.y + tangent.y * 0.25,
      z: grabPoint.z + tangent.z * 0.25,
    },
    vp,
    viewportWidth,
    viewportHeight,
  );
  if (p0.visible && p1.visible) {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-3) {
      return { tx: dx / len, ty: dy / len };
    }
  }
  return { tx: 1, ty: 0 };
}
