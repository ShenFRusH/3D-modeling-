import type { Aabb } from './aabb';
import type { Mat4 } from './mat4';

/**
 * 6-plane view frustum extractor (Gribb–Hartmann method) for fast AABB culling.
 * Planes stored flat as [nx, ny, nz, d] * 6 in a Float32Array(24) for zero allocations.
 */

export class Frustum {
  private readonly planes = new Float32Array(24);

  public setFromViewProjection(vp: Mat4): void {
    // Left:   row3 + row0
    this.setPlane(0, vp[3] + vp[0], vp[7] + vp[4], vp[11] + vp[8], vp[15] + vp[12]);
    // Right:  row3 - row0
    this.setPlane(1, vp[3] - vp[0], vp[7] - vp[4], vp[11] - vp[8], vp[15] - vp[12]);
    // Bottom: row3 + row1
    this.setPlane(2, vp[3] + vp[1], vp[7] + vp[5], vp[11] + vp[9], vp[15] + vp[13]);
    // Top:    row3 - row1
    this.setPlane(3, vp[3] - vp[1], vp[7] - vp[5], vp[11] - vp[9], vp[15] - vp[13]);
    // Near:   row3 + row2
    this.setPlane(4, vp[3] + vp[2], vp[7] + vp[6], vp[11] + vp[10], vp[15] + vp[14]);
    // Far:    row3 - row2
    this.setPlane(5, vp[3] - vp[2], vp[7] - vp[6], vp[11] - vp[10], vp[15] - vp[14]);
  }

  private setPlane(index: number, nx: number, ny: number, nz: number, d: number): void {
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const base = index * 4;
    if (len > 1e-8) {
      const inv = 1 / len;
      this.planes[base] = nx * inv;
      this.planes[base + 1] = ny * inv;
      this.planes[base + 2] = nz * inv;
      this.planes[base + 3] = d * inv;
    } else {
      this.planes[base] = 0;
      this.planes[base + 1] = 0;
      this.planes[base + 2] = 0;
      this.planes[base + 3] = 0;
    }
  }

  public intersectsAabb(box: Aabb): boolean {
    const p = this.planes;
    for (let i = 0; i < 6; i++) {
      const base = i * 4;
      const nx = p[base];
      const ny = p[base + 1];
      const nz = p[base + 2];
      const d = p[base + 3];

      // Pick the positive vertex furthest along the plane normal
      const px = nx >= 0 ? box.maxX : box.minX;
      const py = ny >= 0 ? box.maxY : box.minY;
      const pz = nz >= 0 ? box.maxZ : box.minZ;

      if (nx * px + ny * py + nz * pz + d < 0) {
        return false;
      }
    }
    return true;
  }
}
