import type { EntityId } from '../id';
import type { Vec3 } from '../math/vec3';
import type { HalfEdgeMesh, HEVertex } from './halfEdge';

/**
 * Triangulates a HalfEdgeMesh into GPU-ready interleaved buffers while preserving
 * logical polygon edges for clean wireframe rendering (quads stay quads, n-gons stay n-gons).
 *
 * Interleaved vertex format: [posX, posY, posZ, normX, normY, normZ] (6 floats = 24 bytes stride).
 */

export interface RenderMeshData {
  /** Interleaved float32 positions + normals: [px, py, pz, nx, ny, nz, ...] */
  vertices: Float32Array;
  /** Triangle indices for GL_TRIANGLES solid rendering */
  triangleIndices: Uint32Array;
  /** Line segment indices for GL_LINES wireframe rendering (logical polygon edges only) */
  edgeIndices: Uint32Array;
  /** Maps each triangle (triangleIndices.length / 3) back to its logical HEFace ID */
  triangleFaceIds: Uint32Array;
  /** Maps each GPU vertex corner back to its stable HEVertex ID */
  vertexSourceIds: Uint32Array;
  /** Maps each GPU vertex corner back to its incident HEFace ID */
  vertexFaceIds: Uint32Array;
  /** Logical face count (tris + quads + n-gons) */
  faceCount: number;
  /** Logical edge count */
  edgeCount: number;
  /** Triangulated GPU triangle count */
  triangleCount: number;
}

interface Point2D {
  x: number;
  y: number;
  localIdx: number;
}

function signedArea2D(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function cross2D(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointInTriangle2D(p: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean {
  const c1 = cross2D(a, b, p);
  const c2 = cross2D(b, c, p);
  const c3 = cross2D(c, a, p);
  return c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7;
}

/**
 * Projects a 3D polygon onto its dominant normal plane and runs ear-clipping triangulation.
 * Works cleanly for triangles, quads, convex n-gons, and concave planar n-gons.
 */
function triangulatePolygon(verts: HEVertex[], normal: Vec3): Array<[number, number, number]> {
  const n = verts.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];
  if (n === 4) {
    // Fast quad split along the shorter diagonal or deterministic (0,1,2), (0,2,3)
    return [
      [0, 1, 2],
      [0, 2, 3],
    ];
  }

  // Choose dominant axis to drop for well-conditioned 2D projection
  const ax = Math.abs(normal.x);
  const ay = Math.abs(normal.y);
  const az = Math.abs(normal.z);

  const polygon: Point2D[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = verts[i];
    if (az >= ax && az >= ay) {
      polygon[i] = { x: v.x, y: v.y, localIdx: i };
    } else if (ay >= ax && ay >= az) {
      polygon[i] = { x: v.x, y: v.z, localIdx: i };
    } else {
      polygon[i] = { x: v.y, y: v.z, localIdx: i };
    }
  }

  // Ensure CCW winding in 2D projection for ear test
  if (signedArea2D(polygon) < 0) {
    polygon.reverse();
  }

  const tris: Array<[number, number, number]> = [];
  const active = polygon.slice();
  let guard = n * n;

  while (active.length > 3 && guard > 0) {
    guard--;
    let earFound = false;

    for (let i = 0; i < active.length; i++) {
      const prev = active[(i - 1 + active.length) % active.length];
      const curr = active[i];
      const next = active[(i + 1) % active.length];

      if (cross2D(prev, curr, next) <= 1e-7) {
        continue;
      }

      let containsPoint = false;
      for (let j = 0; j < active.length; j++) {
        if (j === i || j === (i - 1 + active.length) % active.length || j === (i + 1) % active.length) {
          continue;
        }
        if (pointInTriangle2D(active[j], prev, curr, next)) {
          containsPoint = true;
          break;
        }
      }

      if (!containsPoint) {
        tris.push([prev.localIdx, curr.localIdx, next.localIdx]);
        active.splice(i, 1);
        earFound = true;
        break;
      }
    }

    if (!earFound) {
      // Degenerate/non-planar fallback: fan triangulation
      for (let k = 1; k < active.length - 1; k++) {
        tris.push([active[0].localIdx, active[k].localIdx, active[k + 1].localIdx]);
      }
      return tris;
    }
  }

  if (active.length === 3) {
    tris.push([active[0].localIdx, active[1].localIdx, active[2].localIdx]);
  }

  // Preserve original 3D winding orientation by checking triangle normal vs face normal
  const fixedTris: Array<[number, number, number]> = new Array(tris.length);
  for (let i = 0; i < tris.length; i++) {
    const [i0, i1, i2] = tris[i];
    const v0 = verts[i0];
    const v1 = verts[i1];
    const v2 = verts[i2];
    const e1x = v1.x - v0.x, e1y = v1.y - v0.y, e1z = v1.z - v0.z;
    const e2x = v2.x - v0.x, e2y = v2.y - v0.y, e2z = v2.z - v0.z;
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    if (cx * normal.x + cy * normal.y + cz * normal.z < 0) {
      fixedTris[i] = [i0, i2, i1];
    } else {
      fixedTris[i] = [i0, i1, i2];
    }
  }

  return fixedTris;
}

export function buildRenderMeshData(mesh: HalfEdgeMesh): RenderMeshData {
  if (mesh.vertexNormals.size === 0 && mesh.faceCount > 0) {
    mesh.recomputeNormals();
  }

  const vertexFloats: number[] = [];
  const vertexSourceIds: number[] = [];
  const vertexFaceIds: number[] = [];
  const triangleIndices: number[] = [];
  const triangleFaceIds: number[] = [];
  const edgeIndices: number[] = [];

  // Map undirected edgeId -> pair of GPU vertex indices so wireframe renders logical edges once
  const renderedEdges = new Set<EntityId>();

  // Track a single representative GPU vertex index per logical vertex for wireframe edges
  // (wireframe only reads position, so sharing position avoids duplicate line draws).
  const firstGpuIndexByVertex = new Map<EntityId, number>();

  for (const face of mesh.faces.values()) {
    const verts = mesh.getFaceVertices(face.id);
    if (verts.length < 3) continue;

    const baseGpuIdx = vertexFloats.length / 6;

    for (let i = 0; i < verts.length; i++) {
      const v = verts[i];
      const gpuIdx = baseGpuIdx + i;
      if (!firstGpuIndexByVertex.has(v.id)) {
        firstGpuIndexByVertex.set(v.id, gpuIdx);
      }

      const n = face.smooth ? mesh.vertexNormals.get(v.id) ?? face.normal : face.normal;
      vertexFloats.push(v.x, v.y, v.z, n.x, n.y, n.z);
      vertexSourceIds.push(v.id);
      vertexFaceIds.push(face.id);
    }

    const localTris = triangulatePolygon(verts, face.normal);
    for (let i = 0; i < localTris.length; i++) {
      const [a, b, c] = localTris[i];
      triangleIndices.push(baseGpuIdx + a, baseGpuIdx + b, baseGpuIdx + c);
      triangleFaceIds.push(face.id);
    }

    // Collect logical polygon edges from the half-edge loop
    let currentHeId = face.halfEdgeId;
    const startHeId = currentHeId;
    let guard = 0;
    do {
      const he = mesh.halfEdges.get(currentHeId);
      if (!he) break;
      if (!renderedEdges.has(he.edgeId)) {
        renderedEdges.add(he.edgeId);
        const idxA = firstGpuIndexByVertex.get(he.originVertexId);
        const idxB = firstGpuIndexByVertex.get(he.targetVertexId);
        if (idxA !== undefined && idxB !== undefined) {
          edgeIndices.push(idxA, idxB);
        }
      }
      currentHeId = he.nextId;
      guard++;
    } while (currentHeId !== startHeId && guard < verts.length + 2);
  }

  return {
    vertices: new Float32Array(vertexFloats),
    triangleIndices: new Uint32Array(triangleIndices),
    edgeIndices: new Uint32Array(edgeIndices),
    triangleFaceIds: new Uint32Array(triangleFaceIds),
    vertexSourceIds: new Uint32Array(vertexSourceIds),
    vertexFaceIds: new Uint32Array(vertexFaceIds),
    faceCount: mesh.faceCount,
    edgeCount: renderedEdges.size,
    triangleCount: triangleIndices.length / 3,
  };
}

/**
 * Updates only GPU vertex slots whose logical vertex or incident face normal changed,
 * returning [minSlot, maxSlot) for partial gl.bufferSubData upload.
 */
export function updateRenderMeshVertices(
  mesh: HalfEdgeMesh,
  data: RenderMeshData,
  dirtyVertexIds: ReadonlySet<EntityId>,
): { startSlot: number; endSlot: number } | null {
  if (dirtyVertexIds.size === 0) return null;

  // Identify faces incident to any moved vertex so their flat normals & corners also refresh
  const dirtyFaces = new Set<EntityId>();
  const slotCount = data.vertexSourceIds.length;
  for (let slot = 0; slot < slotCount; slot++) {
    if (dirtyVertexIds.has(data.vertexSourceIds[slot])) {
      dirtyFaces.add(data.vertexFaceIds[slot]);
    }
  }

  let minSlot = Infinity;
  let maxSlot = -1;

  for (let slot = 0; slot < slotCount; slot++) {
    const vId = data.vertexSourceIds[slot];
    const fId = data.vertexFaceIds[slot];
    if (!dirtyVertexIds.has(vId) && !dirtyFaces.has(fId)) continue;

    const v = mesh.vertices.get(vId);
    const face = mesh.faces.get(fId);
    if (!v || !face) continue;

    const n = face.smooth ? mesh.vertexNormals.get(vId) ?? face.normal : face.normal;
    const base = slot * 6;
    data.vertices[base] = v.x;
    data.vertices[base + 1] = v.y;
    data.vertices[base + 2] = v.z;
    data.vertices[base + 3] = n.x;
    data.vertices[base + 4] = n.y;
    data.vertices[base + 5] = n.z;

    if (slot < minSlot) minSlot = slot;
    if (slot + 1 > maxSlot) maxSlot = slot + 1;
  }

  if (maxSlot <= minSlot) return null;
  return { startSlot: minSlot, endSlot: maxSlot };
}
