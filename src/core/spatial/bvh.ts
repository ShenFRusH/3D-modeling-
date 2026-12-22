import {
  aabbCreateEmpty,
  aabbExpandPoint,
  aabbIntersectRay,
  type Aabb,
} from '../math/aabb';
import type { Vec3 } from '../math/vec3';
import type { RenderMeshData } from '../mesh/triangulate';

/**
 * Bounding Volume Hierarchy (BVH) over triangulated mesh geometry for fast
 * ray-triangle picking (prepared for Stage 2 object/face/edge/vertex selection).
 */

export interface Ray {
  origin: Vec3;
  direction: Vec3;
}

export interface BvhHit {
  distance: number;
  triangleIndex: number;
  faceId: number;
  hitPoint: Vec3;
  barycentricU: number;
  barycentricV: number;
}

interface BvhNode {
  bounds: Aabb;
  leftChild: number; // -1 if leaf
  rightChild: number;
  startTri: number;
  triCount: number;
}

const MAX_LEAF_TRIS = 4;

export class BvhTree {
  private readonly nodes: BvhNode[] = [];
  private readonly triOrder: Uint32Array;
  private readonly vertices: Float32Array;
  private readonly triangleIndices: Uint32Array;
  private readonly triangleFaceIds: Uint32Array;
  private readonly triCentroids: Float32Array;

  constructor(data: RenderMeshData) {
    this.vertices = data.vertices;
    this.triangleIndices = data.triangleIndices;
    this.triangleFaceIds = data.triangleFaceIds;

    const count = data.triangleCount;
    this.triOrder = new Uint32Array(count);
    this.triCentroids = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      this.triOrder[i] = i;
      const i0 = this.triangleIndices[i * 3] * 6;
      const i1 = this.triangleIndices[i * 3 + 1] * 6;
      const i2 = this.triangleIndices[i * 3 + 2] * 6;
      this.triCentroids[i * 3] = (this.vertices[i0] + this.vertices[i1] + this.vertices[i2]) / 3;
      this.triCentroids[i * 3 + 1] =
        (this.vertices[i0 + 1] + this.vertices[i1 + 1] + this.vertices[i2 + 1]) / 3;
      this.triCentroids[i * 3 + 2] =
        (this.vertices[i0 + 2] + this.vertices[i1 + 2] + this.vertices[i2 + 2]) / 3;
    }

    if (count > 0) {
      this.buildNode(0, count);
    }
  }

  public get nodeCount(): number {
    return this.nodes.length;
  }

  private buildNode(start: number, count: number): number {
    const nodeIdx = this.nodes.length;
    const bounds = aabbCreateEmpty();

    let cMinX = Infinity, cMaxX = -Infinity;
    let cMinY = Infinity, cMaxY = -Infinity;
    let cMinZ = Infinity, cMaxZ = -Infinity;

    for (let i = start; i < start + count; i++) {
      const tri = this.triOrder[i];
      const v0 = this.triangleIndices[tri * 3] * 6;
      const v1 = this.triangleIndices[tri * 3 + 1] * 6;
      const v2 = this.triangleIndices[tri * 3 + 2] * 6;
      aabbExpandPoint(bounds, this.vertices[v0], this.vertices[v0 + 1], this.vertices[v0 + 2]);
      aabbExpandPoint(bounds, this.vertices[v1], this.vertices[v1 + 1], this.vertices[v1 + 2]);
      aabbExpandPoint(bounds, this.vertices[v2], this.vertices[v2 + 1], this.vertices[v2 + 2]);

      const cx = this.triCentroids[tri * 3];
      const cy = this.triCentroids[tri * 3 + 1];
      const cz = this.triCentroids[tri * 3 + 2];
      if (cx < cMinX) cMinX = cx;
      if (cx > cMaxX) cMaxX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cy > cMaxY) cMaxY = cy;
      if (cz < cMinZ) cMinZ = cz;
      if (cz > cMaxZ) cMaxZ = cz;
    }

    const node: BvhNode = {
      bounds,
      leftChild: -1,
      rightChild: -1,
      startTri: start,
      triCount: count,
    };
    this.nodes.push(node);

    if (count <= MAX_LEAF_TRIS) {
      return nodeIdx;
    }

    // Choose axis with largest centroid spread
    const extentX = cMaxX - cMinX;
    const extentY = cMaxY - cMinY;
    const extentZ = cMaxZ - cMinZ;
    let axis = 0;
    let split = 0.5 * (cMinX + cMaxX);
    if (extentY >= extentX && extentY >= extentZ) {
      axis = 1;
      split = 0.5 * (cMinY + cMaxY);
    } else if (extentZ >= extentX && extentZ >= extentY) {
      axis = 2;
      split = 0.5 * (cMinZ + cMaxZ);
    }

    // Partition in-place
    let mid = start;
    for (let i = start; i < start + count; i++) {
      const tri = this.triOrder[i];
      if (this.triCentroids[tri * 3 + axis] < split) {
        const tmp = this.triOrder[i];
        this.triOrder[i] = this.triOrder[mid];
        this.triOrder[mid] = tmp;
        mid++;
      }
    }

    // Fallback to median split if all centroids sit on one side
    if (mid === start || mid === start + count) {
      mid = start + (count >> 1);
    }

    node.leftChild = this.buildNode(start, mid - start);
    node.rightChild = this.buildNode(mid, start + count - mid);
    return nodeIdx;
  }

  /**
   * Intersects a local-space ray against the BVH using Möller–Trumbore ray-triangle tests.
   */
  public raycast(ray: Ray, maxDistance = Infinity): BvhHit | null {
    if (this.nodes.length === 0) return null;

    const invDirX = Math.abs(ray.direction.x) > 1e-8 ? 1 / ray.direction.x : Infinity;
    const invDirY = Math.abs(ray.direction.y) > 1e-8 ? 1 / ray.direction.y : Infinity;
    const invDirZ = Math.abs(ray.direction.z) > 1e-8 ? 1 / ray.direction.z : Infinity;

    let closestDist = maxDistance;
    let hitTri = -1;
    let hitU = 0;
    let hitV = 0;

    const stack: number[] = [0];

    while (stack.length > 0) {
      const nodeIdx = stack.pop()!;
      const node = this.nodes[nodeIdx];

      if (
        aabbIntersectRay(node.bounds, ray.origin, invDirX, invDirY, invDirZ, closestDist) ===
        Infinity
      ) {
        continue;
      }

      if (node.leftChild === -1) {
        // Leaf: test triangles
        for (let i = node.startTri; i < node.startTri + node.triCount; i++) {
          const tri = this.triOrder[i];
          const res = this.intersectTriangle(tri, ray, closestDist);
          if (res !== null) {
            closestDist = res.t;
            hitTri = tri;
            hitU = res.u;
            hitV = res.v;
          }
        }
      } else {
        stack.push(node.leftChild, node.rightChild);
      }
    }

    if (hitTri === -1) return null;

    return {
      distance: closestDist,
      triangleIndex: hitTri,
      faceId: this.triangleFaceIds[hitTri],
      hitPoint: {
        x: ray.origin.x + ray.direction.x * closestDist,
        y: ray.origin.y + ray.direction.y * closestDist,
        z: ray.origin.z + ray.direction.z * closestDist,
      },
      barycentricU: hitU,
      barycentricV: hitV,
    };
  }

  private intersectTriangle(
    triIdx: number,
    ray: Ray,
    maxDist: number,
  ): { t: number; u: number; v: number } | null {
    const i0 = this.triangleIndices[triIdx * 3] * 6;
    const i1 = this.triangleIndices[triIdx * 3 + 1] * 6;
    const i2 = this.triangleIndices[triIdx * 3 + 2] * 6;

    const v0x = this.vertices[i0], v0y = this.vertices[i0 + 1], v0z = this.vertices[i0 + 2];
    const e1x = this.vertices[i1] - v0x;
    const e1y = this.vertices[i1 + 1] - v0y;
    const e1z = this.vertices[i1 + 2] - v0z;
    const e2x = this.vertices[i2] - v0x;
    const e2y = this.vertices[i2 + 1] - v0y;
    const e2z = this.vertices[i2 + 2] - v0z;

    const px = ray.direction.y * e2z - ray.direction.z * e2y;
    const py = ray.direction.z * e2x - ray.direction.x * e2z;
    const pz = ray.direction.x * e2y - ray.direction.y * e2x;

    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-8) return null;

    const invDet = 1 / det;
    const tx = ray.origin.x - v0x;
    const ty = ray.origin.y - v0y;
    const tz = ray.origin.z - v0z;

    const u = (tx * px + ty * py + tz * pz) * invDet;
    if (u < 0 || u > 1) return null;

    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;

    const v = (ray.direction.x * qx + ray.direction.y * qy + ray.direction.z * qz) * invDet;
    if (v < 0 || u + v > 1) return null;

    const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
    if (t < 1e-5 || t > maxDist) return null;

    return { t, u, v };
  }
}
