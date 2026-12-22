import { HalfEdgeMesh } from './halfEdge';
import type { EntityId } from '../id';

/**
 * Procedural primitive generators built directly on the Half-Edge topology:
 * - Cube: 6 quads (8 vertices, 12 edges)
 * - Sphere: UV quads with triangle poles (smooth shading)
 * - Cylinder: N quads + 2 N-gon caps (demonstrates true n-gon support!)
 * - Plane: 1 quad (flat ground-aligned sheet)
 * - Torus: Quad rings (smooth shading)
 *
 * All primitives have their origin (0, 0, 0) at their geometric center.
 */

export type PrimitiveType = 'cube' | 'sphere' | 'cylinder' | 'plane' | 'torus';

export interface CubePrimitiveParams {
  type: 'cube';
  width: number;
  height: number;
  depth: number;
}

export interface SpherePrimitiveParams {
  type: 'sphere';
  radius: number;
  segments: number;
  rings: number;
}

export interface CylinderPrimitiveParams {
  type: 'cylinder';
  radius: number;
  height: number;
  segments: number;
}

export interface PlanePrimitiveParams {
  type: 'plane';
  width: number;
  depth: number;
}

export interface TorusPrimitiveParams {
  type: 'torus';
  majorRadius: number;
  minorRadius: number;
  majorSegments: number;
  minorSegments: number;
}

export type PrimitiveParams =
  | CubePrimitiveParams
  | SpherePrimitiveParams
  | CylinderPrimitiveParams
  | PlanePrimitiveParams
  | TorusPrimitiveParams;

export interface PrimitiveMetadata {
  type: PrimitiveType;
  labelRu: string;
  defaultColor: [number, number, number];
}

export const PRIMITIVE_CATALOG: readonly PrimitiveMetadata[] = [
  { type: 'cube', labelRu: 'Куб', defaultColor: [0.66, 0.69, 0.74] },
  { type: 'sphere', labelRu: 'Сфера', defaultColor: [0.63, 0.68, 0.74] },
  { type: 'cylinder', labelRu: 'Цилиндр', defaultColor: [0.71, 0.68, 0.64] },
  { type: 'plane', labelRu: 'Плоскость', defaultColor: [0.54, 0.58, 0.63] },
  { type: 'torus', labelRu: 'Тор', defaultColor: [0.74, 0.64, 0.57] },
] as const;

/**
 * Default creation dialog parameters — dimension sizes default to 1.
 */
export function getDefaultPrimitiveParams(type: PrimitiveType): PrimitiveParams {
  switch (type) {
    case 'cube':
      return { type: 'cube', width: 1, height: 1, depth: 1 };
    case 'sphere':
      return { type: 'sphere', radius: 1, segments: 24, rings: 16 };
    case 'cylinder':
      return { type: 'cylinder', radius: 1, height: 1, segments: 20 };
    case 'plane':
      return { type: 'plane', width: 1, depth: 1 };
    case 'torus':
      return {
        type: 'torus',
        majorRadius: 1,
        minorRadius: 0.35,
        majorSegments: 28,
        minorSegments: 16,
      };
  }
}

export function clonePrimitiveParams(params: PrimitiveParams | null): PrimitiveParams | null {
  return params ? { ...params } : null;
}

export function createBoxMesh(width = 1.6, height = 1.6, depth = 1.6): HalfEdgeMesh {
  const mesh = new HalfEdgeMesh();
  const hx = Math.max(0.001, Math.abs(width)) * 0.5;
  const hy = Math.max(0.001, Math.abs(height)) * 0.5;
  const hz = Math.max(0.001, Math.abs(depth)) * 0.5;

  // Centered around (0, 0, 0)
  const v0 = mesh.addVertex(-hx, -hy, hz).id;
  const v1 = mesh.addVertex(hx, -hy, hz).id;
  const v2 = mesh.addVertex(hx, hy, hz).id;
  const v3 = mesh.addVertex(-hx, hy, hz).id;
  const v4 = mesh.addVertex(-hx, -hy, -hz).id;
  const v5 = mesh.addVertex(hx, -hy, -hz).id;
  const v6 = mesh.addVertex(hx, hy, -hz).id;
  const v7 = mesh.addVertex(-hx, hy, -hz).id;

  // 6 outward CCW quad faces
  mesh.addFace([v0, v1, v2, v3], false); // Front (+Z)
  mesh.addFace([v5, v4, v7, v6], false); // Back (-Z)
  mesh.addFace([v1, v5, v6, v2], false); // Right (+X)
  mesh.addFace([v4, v0, v3, v7], false); // Left (-X)
  mesh.addFace([v3, v2, v6, v7], false); // Top (+Y)
  mesh.addFace([v4, v5, v1, v0], false); // Bottom (-Y)

  mesh.recomputeNormals();
  return mesh;
}

export function createCubeMesh(size = 1.6): HalfEdgeMesh {
  return createBoxMesh(size, size, size);
}

export function createPlaneMesh(width = 2.4, depth = width): HalfEdgeMesh {
  const mesh = new HalfEdgeMesh();
  const hx = Math.max(0.001, Math.abs(width)) * 0.5;
  const hz = Math.max(0.001, Math.abs(depth)) * 0.5;

  // Centered flat quad in XZ plane at Y = 0
  const v0 = mesh.addVertex(-hx, 0, hz).id;
  const v1 = mesh.addVertex(hx, 0, hz).id;
  const v2 = mesh.addVertex(hx, 0, -hz).id;
  const v3 = mesh.addVertex(-hx, 0, -hz).id;

  mesh.addFace([v0, v1, v2, v3], false);
  mesh.recomputeNormals();
  return mesh;
}

export function createSphereMesh(radius = 0.9, segments = 24, rings = 16): HalfEdgeMesh {
  const rSafe = Math.max(0.001, Math.abs(radius));
  const segSafe = Math.max(6, Math.min(64, Math.round(segments)));
  const ringSafe = Math.max(4, Math.min(48, Math.round(rings)));
  const mesh = new HalfEdgeMesh();

  const topId = mesh.addVertex(0, rSafe, 0).id;
  const ringVerts: EntityId[][] = [];

  for (let r = 1; r < ringSafe; r++) {
    const phi = (r / ringSafe) * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const row: EntityId[] = [];

    for (let s = 0; s < segSafe; s++) {
      const theta = (s / segSafe) * Math.PI * 2;
      const x = rSafe * sinPhi * Math.cos(theta);
      const y = rSafe * cosPhi;
      const z = rSafe * sinPhi * Math.sin(theta);
      row.push(mesh.addVertex(x, y, z).id);
    }
    ringVerts.push(row);
  }

  const bottomId = mesh.addVertex(0, -rSafe, 0).id;

  // Top triangle cap
  const firstRing = ringVerts[0];
  for (let s = 0; s < segSafe; s++) {
    const next = (s + 1) % segSafe;
    mesh.addFace([topId, firstRing[next], firstRing[s]], true);
  }

  // Middle quad bands
  for (let r = 0; r < ringVerts.length - 1; r++) {
    const upper = ringVerts[r];
    const lower = ringVerts[r + 1];
    for (let s = 0; s < segSafe; s++) {
      const next = (s + 1) % segSafe;
      mesh.addFace([upper[s], upper[next], lower[next], lower[s]], true);
    }
  }

  // Bottom triangle cap
  const lastRing = ringVerts[ringVerts.length - 1];
  for (let s = 0; s < segSafe; s++) {
    const next = (s + 1) % segSafe;
    mesh.addFace([lastRing[s], lastRing[next], bottomId], true);
  }

  mesh.recomputeNormals();
  return mesh;
}

export function createCylinderMesh(radius = 0.75, height = 1.9, segments = 20): HalfEdgeMesh {
  const rSafe = Math.max(0.001, Math.abs(radius));
  const hSafe = Math.max(0.001, Math.abs(height));
  const segSafe = Math.max(3, Math.min(64, Math.round(segments)));
  const mesh = new HalfEdgeMesh();
  const halfH = hSafe * 0.5;
  const bottomRing: EntityId[] = [];
  const topRing: EntityId[] = [];

  for (let i = 0; i < segSafe; i++) {
    const angle = (i / segSafe) * Math.PI * 2;
    const x = rSafe * Math.cos(angle);
    const z = rSafe * Math.sin(angle);
    bottomRing.push(mesh.addVertex(x, -halfH, z).id);
    topRing.push(mesh.addVertex(x, halfH, z).id);
  }

  // Side quads (CCW viewed from outside)
  for (let i = 0; i < segSafe; i++) {
    const next = (i + 1) % segSafe;
    mesh.addFace([bottomRing[next], bottomRing[i], topRing[i], topRing[next]], true);
  }

  // True N-gon top cap (CCW viewed from +Y)
  const topCap = topRing.slice().reverse();
  mesh.addFace(topCap, false);

  // True N-gon bottom cap (CCW viewed from -Y)
  mesh.addFace(bottomRing.slice(), false);

  mesh.recomputeNormals();
  return mesh;
}

export function createTorusMesh(
  majorRadius = 0.85,
  minorRadius = 0.32,
  majorSegments = 28,
  minorSegments = 16,
): HalfEdgeMesh {
  const majR = Math.max(0.001, Math.abs(majorRadius));
  const minR = Math.max(0.001, Math.abs(minorRadius));
  const majSeg = Math.max(6, Math.min(64, Math.round(majorSegments)));
  const minSeg = Math.max(4, Math.min(48, Math.round(minorSegments)));
  const mesh = new HalfEdgeMesh();
  const rings: EntityId[][] = [];

  for (let i = 0; i < majSeg; i++) {
    const u = (i / majSeg) * Math.PI * 2;
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);
    const ring: EntityId[] = [];

    for (let j = 0; j < minSeg; j++) {
      const v = (j / minSeg) * Math.PI * 2;
      const cosV = Math.cos(v);
      const sinV = Math.sin(v);
      const r = majR + minR * cosV;
      const x = r * cosU;
      const y = minR * sinV;
      const z = r * sinU;
      ring.push(mesh.addVertex(x, y, z).id);
    }
    rings.push(ring);
  }

  for (let i = 0; i < majSeg; i++) {
    const nextI = (i + 1) % majSeg;
    const ringA = rings[i];
    const ringB = rings[nextI];
    for (let j = 0; j < minSeg; j++) {
      const nextJ = (j + 1) % minSeg;
      mesh.addFace([ringA[j], ringA[nextJ], ringB[nextJ], ringB[j]], true);
    }
  }

  mesh.recomputeNormals();
  return mesh;
}

export function createPrimitiveMesh(type: PrimitiveType, params?: PrimitiveParams): HalfEdgeMesh {
  if (params && params.type === type) {
    switch (params.type) {
      case 'cube':
        return createBoxMesh(params.width, params.height, params.depth);
      case 'sphere':
        return createSphereMesh(params.radius, params.segments, params.rings);
      case 'cylinder':
        return createCylinderMesh(params.radius, params.height, params.segments);
      case 'plane':
        return createPlaneMesh(params.width, params.depth);
      case 'torus':
        return createTorusMesh(
          params.majorRadius,
          params.minorRadius,
          params.majorSegments,
          params.minorSegments,
        );
    }
  }

  switch (type) {
    case 'cube':
      return createCubeMesh();
    case 'sphere':
      return createSphereMesh();
    case 'cylinder':
      return createCylinderMesh();
    case 'plane':
      return createPlaneMesh();
    case 'torus':
      return createTorusMesh();
  }
}

export function getLegacyDefaultParams(type: PrimitiveType): PrimitiveParams {
  switch (type) {
    case 'cube':
      return { type: 'cube', width: 1.6, height: 1.6, depth: 1.6 };
    case 'sphere':
      return { type: 'sphere', radius: 0.9, segments: 24, rings: 16 };
    case 'cylinder':
      return { type: 'cylinder', radius: 0.75, height: 1.9, segments: 20 };
    case 'plane':
      return { type: 'plane', width: 2.4, depth: 2.4 };
    case 'torus':
      return {
        type: 'torus',
        majorRadius: 0.85,
        minorRadius: 0.32,
        majorSegments: 28,
        minorSegments: 16,
      };
  }
}
