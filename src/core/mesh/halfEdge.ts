import { IdGenerator, type EntityId } from '../id';
import { aabbCreateEmpty, aabbExpandPoint, aabbReset, type Aabb } from '../math/aabb';
import { vec3, vec3Normalize, type Vec3 } from '../math/vec3';
import { MeshDirtyTracker } from './meshDirty';

/**
 * Half-Edge polygonal mesh representation supporting triangles, quads, and arbitrary n-gons.
 * Every vertex, edge, half-edge, and face carries a stable EntityId so future modeling tools
 * and animation skinning weights remain resilient across topology edits.
 *
 * No platform or GPU dependencies — triangulation happens strictly in triangulate.ts.
 */

export interface HEVertex {
  readonly id: EntityId;
  x: number;
  y: number;
  z: number;
  /** An arbitrary outgoing half-edge originating at this vertex, or -1 if isolated. */
  outgoingHalfEdgeId: EntityId;
}

export interface HEEdge {
  readonly id: EntityId;
  /** One of the two half-edges belonging to this undirected edge. */
  halfEdgeId: EntityId;
}

export interface HalfEdge {
  readonly id: EntityId;
  /** Vertex where this half-edge starts. */
  originVertexId: EntityId;
  /** Target vertex where this half-edge ends. */
  targetVertexId: EntityId;
  /** Undirected edge parent. */
  edgeId: EntityId;
  /** Opposite half-edge, or -1 on an open boundary. */
  twinId: EntityId;
  /** Next half-edge around the face loop (CCW). */
  nextId: EntityId;
  /** Previous half-edge around the face loop. */
  prevId: EntityId;
  /** Incident face ID, or -1 if boundary. */
  faceId: EntityId;
}

export interface HEFace {
  readonly id: EntityId;
  /** Starting half-edge of the CCW face loop. */
  halfEdgeId: EntityId;
  /** Cached outward unit normal computed via Newell's method. */
  normal: Vec3;
  /** Cached vertex count (3 = tri, 4 = quad, >4 = n-gon). */
  degree: number;
  /** True for smooth-shaded curved faces; false for flat-shaded crisp faces. */
  smooth: boolean;
}

export interface HalfEdgeValidationResult {
  valid: boolean;
  errors: string[];
}

export interface MeshSnapshot {
  nextId: number;
  vertices: Array<HEVertex>;
  edges: Array<HEEdge>;
  halfEdges: Array<HalfEdge>;
  faces: Array<HEFace>;
}

export class HalfEdgeMesh {
  private readonly idGen = new IdGenerator();
  public readonly vertices = new Map<EntityId, HEVertex>();
  public readonly edges = new Map<EntityId, HEEdge>();
  public readonly halfEdges = new Map<EntityId, HalfEdge>();
  public readonly faces = new Map<EntityId, HEFace>();
  public readonly dirty = new MeshDirtyTracker();
  public readonly localBounds: Aabb = aabbCreateEmpty();

  /** Fast lookup for pairing twin half-edges during face construction: "from->to" -> halfEdgeId */
  private readonly directedEdgeLookup = new Map<string, EntityId>();

  /** Optional smooth vertex normals keyed by vertex ID (computed lazily or via recomputeNormals). */
  public readonly vertexNormals = new Map<EntityId, Vec3>();

  public get vertexCount(): number {
    return this.vertices.size;
  }

  public get edgeCount(): number {
    return this.edges.size;
  }

  public get faceCount(): number {
    return this.faces.size;
  }

  public get halfEdgeCount(): number {
    return this.halfEdges.size;
  }

  public hasDirectedEdge(originId: EntityId, targetId: EntityId): boolean {
    return this.directedEdgeLookup.has(`${originId}->${targetId}`);
  }

  public addVertex(x: number, y: number, z: number, explicitId?: EntityId): HEVertex {
    const id = explicitId !== undefined ? explicitId : this.idGen.next();
    if (explicitId !== undefined) {
      this.idGen.ensureAbove(explicitId);
    }
    const vertex: HEVertex = {
      id,
      x,
      y,
      z,
      outgoingHalfEdgeId: -1,
    };
    this.vertices.set(id, vertex);
    aabbExpandPoint(this.localBounds, x, y, z);
    this.dirty.markTopologyDirty();
    return vertex;
  }

  /**
   * Moves an existing vertex without altering topology so GPU buffers can use partial bufferSubData.
   */
  public setVertexPosition(vertexId: EntityId, x: number, y: number, z: number): boolean {
    const v = this.vertices.get(vertexId);
    if (!v) return false;
    v.x = x;
    v.y = y;
    v.z = z;
    this.recomputeBounds();
    this.recomputeIncidentFaceNormals(vertexId);
    this.dirty.markVertexIdDirty(vertexId);
    return true;
  }

  /**
   * Moves a batch of vertices in one pass (recomputing bounds & normals once)
   * without invalidating mesh topology.
   */
  public applyVertexPositions(positions: ReadonlyMap<EntityId, Vec3>): void {
    if (positions.size === 0) return;
    let anyChanged = false;
    for (const [id, pos] of positions) {
      const v = this.vertices.get(id);
      if (!v) continue;
      v.x = pos.x;
      v.y = pos.y;
      v.z = pos.z;
      this.dirty.markVertexIdDirty(id);
      anyChanged = true;
    }
    if (!anyChanged) return;
    this.recomputeBounds();
    this.recomputeNormals();
  }

  /**
   * Adds a polygon face defined by a CCW list of existing vertex IDs.
   * Supports triangles (3), quads (4), and arbitrary n-gons (N >= 3).
   */
  public addFace(vertexIds: readonly EntityId[], smooth = false, explicitId?: EntityId): HEFace {
    const count = vertexIds.length;
    if (count < 3) {
      throw new Error(`Face requires at least 3 vertices, received ${count}`);
    }

    for (let i = 0; i < count; i++) {
      if (!this.vertices.has(vertexIds[i])) {
        throw new Error(`Unknown vertex ID ${vertexIds[i]} in addFace`);
      }
    }

    const faceId = explicitId !== undefined ? explicitId : this.idGen.next();
    if (explicitId !== undefined) {
      this.idGen.ensureAbove(explicitId);
    }

    const createdHalfEdges: HalfEdge[] = new Array(count);

    for (let i = 0; i < count; i++) {
      const originId = vertexIds[i];
      const targetId = vertexIds[(i + 1) % count];
      const reverseKey = `${targetId}->${originId}`;
      const twinId = this.directedEdgeLookup.get(reverseKey) ?? -1;

      const heId = this.idGen.next();
      let edgeId: EntityId;

      if (twinId !== -1) {
        const twin = this.halfEdges.get(twinId)!;
        edgeId = twin.edgeId;
        twin.twinId = heId;
      } else {
        edgeId = this.idGen.next();
        this.edges.set(edgeId, { id: edgeId, halfEdgeId: heId });
      }

      const he: HalfEdge = {
        id: heId,
        originVertexId: originId,
        targetVertexId: targetId,
        edgeId,
        twinId,
        nextId: -1,
        prevId: -1,
        faceId,
      };
      this.halfEdges.set(heId, he);
      createdHalfEdges[i] = he;

      const originVertex = this.vertices.get(originId)!;
      if (originVertex.outgoingHalfEdgeId === -1) {
        originVertex.outgoingHalfEdgeId = heId;
      }

      const forwardKey = `${originId}->${targetId}`;
      if (!this.directedEdgeLookup.has(forwardKey)) {
        this.directedEdgeLookup.set(forwardKey, heId);
      }
    }

    // Link CCW next/prev cycle
    for (let i = 0; i < count; i++) {
      const he = createdHalfEdges[i];
      he.nextId = createdHalfEdges[(i + 1) % count].id;
      he.prevId = createdHalfEdges[(i - 1 + count) % count].id;
    }

    const face: HEFace = {
      id: faceId,
      halfEdgeId: createdHalfEdges[0].id,
      normal: vec3(0, 1, 0),
      degree: count,
      smooth,
    };
    this.computeFaceNormal(face);
    this.faces.set(faceId, face);
    this.dirty.markTopologyDirty();
    return face;
  }

  /**
   * Removes a polygon face and cleanly unlinks its half-edges, twins, and unused edges.
   */
  public removeFace(faceId: EntityId): boolean {
    const face = this.faces.get(faceId);
    if (!face) return false;

    const faceHalfEdges: HalfEdge[] = [];
    let currentId = face.halfEdgeId;
    const startId = currentId;
    let safety = 0;
    const maxSteps = Math.max(this.halfEdges.size + 2, face.degree + 4);

    do {
      const he = this.halfEdges.get(currentId);
      if (!he) break;
      faceHalfEdges.push(he);
      currentId = he.nextId;
      safety++;
    } while (currentId !== startId && safety < maxSteps);

    for (let i = 0; i < faceHalfEdges.length; i++) {
      const he = faceHalfEdges[i];
      const key = `${he.originVertexId}->${he.targetVertexId}`;
      if (this.directedEdgeLookup.get(key) === he.id) {
        this.directedEdgeLookup.delete(key);
      }

      if (he.twinId !== -1) {
        const twin = this.halfEdges.get(he.twinId);
        if (twin) {
          twin.twinId = -1;
          const edge = this.edges.get(he.edgeId);
          if (edge) {
            edge.halfEdgeId = twin.id;
          }
        }
      } else {
        this.edges.delete(he.edgeId);
      }

      this.halfEdges.delete(he.id);
    }

    this.faces.delete(faceId);
    this.dirty.markTopologyDirty();
    return true;
  }

  /**
   * Reassigns outgoingHalfEdgeId for all vertices from live half-edges and
   * optionally removes isolated vertices and dangling edges.
   */
  public cleanupUnusedTopology(removeIsolatedVertices = true): void {
    for (const v of this.vertices.values()) {
      v.outgoingHalfEdgeId = -1;
    }

    for (const he of this.halfEdges.values()) {
      const v = this.vertices.get(he.originVertexId);
      if (v && v.outgoingHalfEdgeId === -1) {
        v.outgoingHalfEdgeId = he.id;
      }
    }

    for (const [edgeId, edge] of this.edges) {
      if (!this.halfEdges.has(edge.halfEdgeId)) {
        this.edges.delete(edgeId);
      }
    }

    if (removeIsolatedVertices) {
      for (const [vid, v] of this.vertices) {
        if (v.outgoingHalfEdgeId === -1) {
          this.vertices.delete(vid);
        }
      }
    }

    this.recomputeBounds();
    this.recomputeNormals();
    this.dirty.markTopologyDirty();
  }

  /**
   * Captures a deep topological snapshot for exact undo/redo while preserving EntityIds.
   */
  public captureSnapshot(): MeshSnapshot {
    const vertices: HEVertex[] = [];
    for (const v of this.vertices.values()) {
      vertices.push({ ...v });
    }
    const edges: HEEdge[] = [];
    for (const e of this.edges.values()) {
      edges.push({ ...e });
    }
    const halfEdges: HalfEdge[] = [];
    for (const he of this.halfEdges.values()) {
      halfEdges.push({ ...he });
    }
    const faces: HEFace[] = [];
    for (const f of this.faces.values()) {
      faces.push({
        id: f.id,
        halfEdgeId: f.halfEdgeId,
        normal: { ...f.normal },
        degree: f.degree,
        smooth: f.smooth,
      });
    }
    return {
      nextId: this.idGen.peek(),
      vertices,
      edges,
      halfEdges,
      faces,
    };
  }

  /**
   * Restores a previously captured snapshot (preserving every vertex/edge/face EntityId).
   */
  public restoreSnapshot(snap: MeshSnapshot): void {
    this.vertices.clear();
    this.edges.clear();
    this.halfEdges.clear();
    this.faces.clear();
    this.directedEdgeLookup.clear();

    for (let i = 0; i < snap.vertices.length; i++) {
      this.vertices.set(snap.vertices[i].id, { ...snap.vertices[i] });
    }
    for (let i = 0; i < snap.edges.length; i++) {
      this.edges.set(snap.edges[i].id, { ...snap.edges[i] });
    }
    for (let i = 0; i < snap.halfEdges.length; i++) {
      const he = { ...snap.halfEdges[i] };
      this.halfEdges.set(he.id, he);
      this.directedEdgeLookup.set(`${he.originVertexId}->${he.targetVertexId}`, he.id);
    }
    for (let i = 0; i < snap.faces.length; i++) {
      const f = snap.faces[i];
      this.faces.set(f.id, {
        id: f.id,
        halfEdgeId: f.halfEdgeId,
        normal: { ...f.normal },
        degree: f.degree,
        smooth: f.smooth,
      });
    }

    this.idGen.reset(snap.nextId);
    this.recomputeBounds();
    this.recomputeNormals();
    this.dirty.markTopologyDirty();
  }

  /**
   * Returns ordered vertex IDs around a face loop (CCW).
   */
  public getFaceVertexIds(faceId: EntityId): EntityId[] {
    const face = this.faces.get(faceId);
    if (!face) return [];
    const result: EntityId[] = [];
    let currentId = face.halfEdgeId;
    const startId = currentId;
    let safety = 0;
    const maxSteps = this.halfEdges.size + 1;

    do {
      const he = this.halfEdges.get(currentId);
      if (!he) break;
      result.push(he.originVertexId);
      currentId = he.nextId;
      safety++;
    } while (currentId !== startId && safety < maxSteps);

    return result;
  }

  /**
   * Returns ordered vertex objects around a face loop (CCW).
   */
  public getFaceVertices(faceId: EntityId): HEVertex[] {
    const ids = this.getFaceVertexIds(faceId);
    const out: HEVertex[] = new Array(ids.length);
    for (let i = 0; i < ids.length; i++) {
      out[i] = this.vertices.get(ids[i])!;
    }
    return out;
  }

  /**
   * Computes a robust polygon normal using Newell's method (handles quads & n-gons).
   */
  public computeFaceNormal(face: HEFace): Vec3 {
    let nx = 0;
    let ny = 0;
    let nz = 0;

    let currentId = face.halfEdgeId;
    const startId = currentId;
    let steps = 0;
    const maxSteps = face.degree + 4;

    do {
      const he = this.halfEdges.get(currentId);
      if (!he) break;
      const v0 = this.vertices.get(he.originVertexId)!;
      const v1 = this.vertices.get(he.targetVertexId)!;

      nx += (v0.y - v1.y) * (v0.z + v1.z);
      ny += (v0.z - v1.z) * (v0.x + v1.x);
      nz += (v0.x - v1.x) * (v0.y + v1.y);

      currentId = he.nextId;
      steps++;
    } while (currentId !== startId && steps < maxSteps);

    face.normal.x = nx;
    face.normal.y = ny;
    face.normal.z = nz;
    return vec3Normalize(face.normal, face.normal);
  }

  public recomputeBounds(): Aabb {
    aabbReset(this.localBounds);
    for (const v of this.vertices.values()) {
      aabbExpandPoint(this.localBounds, v.x, v.y, v.z);
    }
    return this.localBounds;
  }

  public recomputeNormals(): void {
    this.vertexNormals.clear();

    for (const face of this.faces.values()) {
      this.computeFaceNormal(face);
    }

    // Initialize accumulators
    for (const id of this.vertices.keys()) {
      this.vertexNormals.set(id, vec3(0, 0, 0));
    }

    // Area-weighted face normal accumulation for smooth shading
    for (const face of this.faces.values()) {
      const verts = this.getFaceVertices(face.id);
      const n = face.normal;
      for (let i = 0; i < verts.length; i++) {
        const vn = this.vertexNormals.get(verts[i].id)!;
        vn.x += n.x;
        vn.y += n.y;
        vn.z += n.z;
      }
    }

    for (const vn of this.vertexNormals.values()) {
      if (vn.x * vn.x + vn.y * vn.y + vn.z * vn.z < 1e-10) {
        vn.x = 0;
        vn.y = 1;
        vn.z = 0;
      } else {
        vec3Normalize(vn, vn);
      }
    }
  }

  private recomputeIncidentFaceNormals(vertexId: EntityId): void {
    for (const face of this.faces.values()) {
      const ids = this.getFaceVertexIds(face.id);
      if (ids.includes(vertexId)) {
        this.computeFaceNormal(face);
      }
    }
    this.recomputeNormals();
  }

  /**
   * Validates half-edge invariants (loop closure, twin symmetry, edge ownership).
   */
  public validate(): HalfEdgeValidationResult {
    const errors: string[] = [];

    for (const [id, he] of this.halfEdges) {
      if (!this.vertices.has(he.originVertexId)) {
        errors.push(`HalfEdge ${id} references missing origin vertex ${he.originVertexId}`);
      }
      if (!this.vertices.has(he.targetVertexId)) {
        errors.push(`HalfEdge ${id} references missing target vertex ${he.targetVertexId}`);
      }
      if (!this.edges.has(he.edgeId)) {
        errors.push(`HalfEdge ${id} references missing edge ${he.edgeId}`);
      }
      if (he.twinId !== -1) {
        const twin = this.halfEdges.get(he.twinId);
        if (!twin) {
          errors.push(`HalfEdge ${id} references missing twin ${he.twinId}`);
        } else {
          if (twin.twinId !== id) {
            errors.push(`HalfEdge ${id} twin symmetry broken with ${twin.id}`);
          }
          if (twin.originVertexId !== he.targetVertexId || twin.targetVertexId !== he.originVertexId) {
            errors.push(`HalfEdge ${id} twin endpoints mismatch with ${twin.id}`);
          }
        }
      }
      const next = this.halfEdges.get(he.nextId);
      if (!next) {
        errors.push(`HalfEdge ${id} missing next ${he.nextId}`);
      } else if (next.prevId !== id) {
        errors.push(`HalfEdge ${id} next.prev mismatch`);
      }
    }

    for (const [faceId, face] of this.faces) {
      const verts = this.getFaceVertexIds(faceId);
      if (verts.length !== face.degree) {
        errors.push(`Face ${faceId} loop length ${verts.length} != degree ${face.degree}`);
      }
    }

    return { valid: errors.length === 0, errors };
  }
}
