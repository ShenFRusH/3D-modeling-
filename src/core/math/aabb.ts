import type { Mat4 } from './mat4';
import type { Vec3 } from './vec3';

/**
 * Axis-Aligned Bounding Box (AABB) for frustum culling and BVH acceleration.
 */

export interface Aabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export function aabbCreateEmpty(): Aabb {
  return {
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  };
}

export function aabbReset(box: Aabb): void {
  box.minX = Infinity;
  box.minY = Infinity;
  box.minZ = Infinity;
  box.maxX = -Infinity;
  box.maxY = -Infinity;
  box.maxZ = -Infinity;
}

export function aabbExpandPoint(box: Aabb, x: number, y: number, z: number): void {
  if (x < box.minX) box.minX = x;
  if (y < box.minY) box.minY = y;
  if (z < box.minZ) box.minZ = z;
  if (x > box.maxX) box.maxX = x;
  if (y > box.maxY) box.maxY = y;
  if (z > box.maxZ) box.maxZ = z;
}

export function aabbExpandBox(target: Aabb, other: Aabb): void {
  if (other.minX < target.minX) target.minX = other.minX;
  if (other.minY < target.minY) target.minY = other.minY;
  if (other.minZ < target.minZ) target.minZ = other.minZ;
  if (other.maxX > target.maxX) target.maxX = other.maxX;
  if (other.maxY > target.maxY) target.maxY = other.maxY;
  if (other.maxZ > target.maxZ) target.maxZ = other.maxZ;
}

export function aabbIsValid(box: Aabb): boolean {
  return box.minX <= box.maxX && box.minY <= box.maxY && box.minZ <= box.maxZ;
}

/**
 * Transforms a local-space AABB by a 4x4 matrix into a tight world-space AABB
 * using Arvo's fast axis-interval method (zero allocations).
 */
export function aabbTransform(out: Aabb, local: Aabb, m: Mat4): Aabb {
  if (!aabbIsValid(local)) {
    aabbReset(out);
    return out;
  }

  let minX = m[12], maxX = m[12];
  let minY = m[13], maxY = m[13];
  let minZ = m[14], maxZ = m[14];

  const lMin = [local.minX, local.minY, local.minZ];
  const lMax = [local.maxX, local.maxY, local.maxZ];

  for (let col = 0; col < 3; col++) {
    const cOffset = col * 4;
    const mn = lMin[col];
    const mx = lMax[col];

    const ax = m[cOffset] * mn;
    const bx = m[cOffset] * mx;
    minX += ax < bx ? ax : bx;
    maxX += ax < bx ? bx : ax;

    const ay = m[cOffset + 1] * mn;
    const by = m[cOffset + 1] * mx;
    minY += ay < by ? ay : by;
    maxY += ay < by ? by : ay;

    const az = m[cOffset + 2] * mn;
    const bz = m[cOffset + 2] * mx;
    minZ += az < bz ? az : bz;
    maxZ += az < bz ? bz : az;
  }

  out.minX = minX;
  out.minY = minY;
  out.minZ = minZ;
  out.maxX = maxX;
  out.maxY = maxY;
  out.maxZ = maxZ;
  return out;
}

/**
 * Ray-AABB slab intersection test. Returns distance t >= 0 or Infinity on miss.
 */
export function aabbIntersectRay(
  box: Aabb,
  origin: Vec3,
  invDirX: number,
  invDirY: number,
  invDirZ: number,
  maxDist: number,
): number {
  const tx1 = (box.minX - origin.x) * invDirX;
  const tx2 = (box.maxX - origin.x) * invDirX;
  let tmin = tx1 < tx2 ? tx1 : tx2;
  let tmax = tx1 < tx2 ? tx2 : tx1;

  const ty1 = (box.minY - origin.y) * invDirY;
  const ty2 = (box.maxY - origin.y) * invDirY;
  const tyMin = ty1 < ty2 ? ty1 : ty2;
  const tyMax = ty1 < ty2 ? ty2 : ty1;
  if (tyMin > tmin) tmin = tyMin;
  if (tyMax < tmax) tmax = tyMax;

  const tz1 = (box.minZ - origin.z) * invDirZ;
  const tz2 = (box.maxZ - origin.z) * invDirZ;
  const tzMin = tz1 < tz2 ? tz1 : tz2;
  const tzMax = tz1 < tz2 ? tz2 : tz1;
  if (tzMin > tmin) tmin = tzMin;
  if (tzMax < tmax) tmax = tzMax;

  if (tmax >= 0 && tmin <= tmax && tmin <= maxDist) {
    return tmin >= 0 ? tmin : 0;
  }
  return Infinity;
}
