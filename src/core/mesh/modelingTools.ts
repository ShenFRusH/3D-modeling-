import type { EntityId } from '../id';
import { vec3, vec3Normalize, type Vec3 } from '../math/vec3';
import type { SelectionMode, SelectionState } from '../selection/selection';
import type { HalfEdge, HalfEdgeMesh } from './halfEdge';

/**
 * Stage 3 Polygonal Modeling Operations on HalfEdgeMesh:
 * 1. extrudeSelection  (faces / boundary edges)
 * 2. insetSelection    (faces)
 * 3. bevelSelection    (edges / face boundaries / vertices)
 * 4. loopCutSelection  (quad edge-ring loop cut & slide)
 * 5. mergeSelection    (vertices >= 2 / edge collapse / face collapse)
 * 6. deleteSelection   (faces / edges / vertices)
 *
 * Every operation preserves untouched EntityIds and maintains closed/open half-edge invariants.
 */

export type ModelingOperationType =
  | 'extrude'
  | 'inset'
  | 'bevel'
  | 'loopCut'
  | 'merge'
  | 'delete'
  | 'close';

export interface ModelingResult {
  applied: boolean;
  message?: string;
  nextSelectionMode?: SelectionMode;
  selectedVertexIds: EntityId[];
  selectedEdgeIds: EntityId[];
  selectedFaceIds: EntityId[];
}

function emptyResult(message?: string): ModelingResult {
  return {
    applied: false,
    message,
    selectedVertexIds: [],
    selectedEdgeIds: [],
    selectedFaceIds: [],
  };
}

function findEdgeIdBetween(
  mesh: HalfEdgeMesh,
  a: EntityId,
  b: EntityId,
): EntityId | null {
  for (const he of mesh.halfEdges.values()) {
    if (
      (he.originVertexId === a && he.targetVertexId === b) ||
      (he.originVertexId === b && he.targetVertexId === a)
    ) {
      return he.edgeId;
    }
  }
  return null;
}

function collectIncidentFacesByVertex(
  mesh: HalfEdgeMesh,
): Map<EntityId, Set<EntityId>> {
  const map = new Map<EntityId, Set<EntityId>>();
  for (const he of mesh.halfEdges.values()) {
    if (he.faceId === -1) continue;
    let set = map.get(he.originVertexId);
    if (!set) {
      set = new Set<EntityId>();
      map.set(he.originVertexId, set);
    }
    set.add(he.faceId);
  }
  return map;
}

/**
 * Computes ordered CCW outgoing half-edges around a vertex (from outside).
 */
function getVertexOutgoingFan(mesh: HalfEdgeMesh, vertexId: EntityId): HalfEdge[] {
  const v = mesh.vertices.get(vertexId);
  if (!v || v.outgoingHalfEdgeId === -1) return [];

  let start = mesh.halfEdges.get(v.outgoingHalfEdgeId);
  if (!start) return [];

  // Rewind to a boundary edge if vertex sits on an open boundary
  let probe = start;
  const maxSteps = mesh.halfEdges.size + 1;
  for (let i = 0; i < maxSteps; i++) {
    if (probe.twinId === -1) break;
    const twin = mesh.halfEdges.get(probe.twinId);
    if (!twin || twin.nextId === -1) break;
    const nextOut = mesh.halfEdges.get(twin.nextId);
    if (!nextOut || nextOut.id === start.id) break;
    probe = nextOut;
    if (i === maxSteps - 1) break;
  }
  start = probe;

  // Walk CCW around vertex using prev -> twin
  const fan: HalfEdge[] = [];
  const visited = new Set<EntityId>();
  let curr: HalfEdge | undefined = start;
  while (curr && !visited.has(curr.id)) {
    visited.add(curr.id);
    fan.push(curr);
    const prev = mesh.halfEdges.get(curr.prevId);
    if (!prev || prev.twinId === -1) break;
    curr = mesh.halfEdges.get(prev.twinId);
  }
  return fan;
}

/**
 * 1. EXTRUDE:
 * - Face mode: region-aware extrusion along average face normal
 * - Edge mode: extrudes open boundary edges into new quad strips
 */
export function extrudeSelection(
  mesh: HalfEdgeMesh,
  selection: SelectionState,
  distance = 0.45,
): ModelingResult {
  if (selection.mode === 'face') {
    const selectedFaces = new Set<EntityId>();
    for (const fid of selection.selectedFaceIds) {
      if (mesh.faces.has(fid)) selectedFaces.add(fid);
    }
    if (selectedFaces.size === 0) {
      return emptyResult('Выберите хотя бы одну грань для экструзии.');
    }

    // Average outward normal of selected region
    const avgN = vec3(0, 0, 0);
    for (const fid of selectedFaces) {
      const f = mesh.faces.get(fid)!;
      avgN.x += f.normal.x;
      avgN.y += f.normal.y;
      avgN.z += f.normal.z;
    }
    if (avgN.x * avgN.x + avgN.y * avgN.y + avgN.z * avgN.z < 1e-8) {
      avgN.x = 0;
      avgN.y = 1;
      avgN.z = 0;
    } else {
      vec3Normalize(avgN, avgN);
    }

    const safeDist =
      Math.abs(distance) < 0.001 ? (distance < 0 ? -0.001 : 0.001) : distance;
    const dx = avgN.x * safeDist;
    const dy = avgN.y * safeDist;
    const dz = avgN.z * safeDist;

    const incidentByVertex = collectIncidentFacesByVertex(mesh);
    const boundaryEdges: Array<{ a: EntityId; b: EntityId; smooth: boolean }> = [];
    const savedFaces: Array<{ verts: EntityId[]; smooth: boolean }> = [];
    const regionVertices = new Set<EntityId>();

    for (const fid of selectedFaces) {
      const f = mesh.faces.get(fid)!;
      const verts = mesh.getFaceVertexIds(fid);
      savedFaces.push({ verts, smooth: f.smooth });
      for (const vid of verts) regionVertices.add(vid);

      let currId = f.halfEdgeId;
      const startId = currId;
      let guard = 0;
      do {
        const he = mesh.halfEdges.get(currId);
        if (!he) break;
        const twin = he.twinId !== -1 ? mesh.halfEdges.get(he.twinId) : undefined;
        if (!twin || !selectedFaces.has(twin.faceId)) {
          boundaryEdges.push({
            a: he.originVertexId,
            b: he.targetVertexId,
            smooth: f.smooth,
          });
        }
        currId = he.nextId;
        guard++;
      } while (currId !== startId && guard < f.degree + 4);
    }

    if (boundaryEdges.length === 0 && selectedFaces.size === mesh.faceCount) {
      // Whole closed shell selected: simply translate vertices along avgN
      for (const vid of regionVertices) {
        const v = mesh.vertices.get(vid)!;
        v.x += dx;
        v.y += dy;
        v.z += dz;
      }
      mesh.recomputeBounds();
      mesh.recomputeNormals();
      mesh.dirty.markTopologyDirty();
      return {
        applied: true,
        nextSelectionMode: 'face',
        selectedVertexIds: [],
        selectedEdgeIds: [],
        selectedFaceIds: Array.from(selectedFaces),
      };
    }

    // Vertices touching any unselected face (or lying on boundary) must be duplicated
    const oldToNew = new Map<EntityId, EntityId>();
    for (const vid of regionVertices) {
      const v = mesh.vertices.get(vid)!;
      const inc = incidentByVertex.get(vid);
      let touchesOutside = false;
      if (inc) {
        for (const incFaceId of inc) {
          if (!selectedFaces.has(incFaceId)) {
            touchesOutside = true;
            break;
          }
        }
      }
      if (!touchesOutside) {
        for (const be of boundaryEdges) {
          if (be.a === vid || be.b === vid) {
            touchesOutside = true;
            break;
          }
        }
      }

      if (touchesOutside) {
        const nv = mesh.addVertex(v.x + dx, v.y + dy, v.z + dz);
        oldToNew.set(vid, nv.id);
      } else {
        v.x += dx;
        v.y += dy;
        v.z += dz;
        oldToNew.set(vid, vid);
      }
    }

    for (const fid of selectedFaces) {
      mesh.removeFace(fid);
    }

    const newFaceIds: EntityId[] = [];
    for (const sf of savedFaces) {
      const mapped = sf.verts.map((id) => oldToNew.get(id) ?? id);
      const nf = mesh.addFace(mapped, sf.smooth);
      newFaceIds.push(nf.id);
    }

    for (const be of boundaryEdges) {
      const na = oldToNew.get(be.a) ?? be.a;
      const nb = oldToNew.get(be.b) ?? be.b;
      if (na !== be.a && nb !== be.b) {
        mesh.addFace([be.a, be.b, nb, na], be.smooth);
      }
    }

    mesh.cleanupUnusedTopology(true);
    return {
      applied: true,
      nextSelectionMode: 'face',
      selectedVertexIds: [],
      selectedEdgeIds: [],
      selectedFaceIds: newFaceIds,
    };
  }

  if (selection.mode === 'edge') {
    const boundaryTargets: Array<{ he: HalfEdge; faceNormal: Vec3; smooth: boolean }> = [];
    for (const eid of selection.selectedEdgeIds) {
      const edge = mesh.edges.get(eid);
      if (!edge) continue;
      const he = mesh.halfEdges.get(edge.halfEdgeId);
      if (!he || he.twinId !== -1) continue;
      const face = mesh.faces.get(he.faceId);
      if (!face) continue;
      boundaryTargets.push({ he, faceNormal: face.normal, smooth: face.smooth });
    }

    if (boundaryTargets.length === 0) {
      return emptyResult('Для экструзии рёбер выберите граничные (открытые) рёбра.');
    }

    // Compute per-vertex extrusion direction
    const vertDirs = new Map<EntityId, Vec3>();
    for (const item of boundaryTargets) {
      const ids = [item.he.originVertexId, item.he.targetVertexId];
      for (const vid of ids) {
        const acc = vertDirs.get(vid) ?? vec3(0, 0, 0);
        acc.x += item.faceNormal.x;
        acc.y += item.faceNormal.y;
        acc.z += item.faceNormal.z;
        vertDirs.set(vid, acc);
      }
    }

    const oldToNew = new Map<EntityId, EntityId>();
    for (const [vid, dir] of vertDirs) {
      const v = mesh.vertices.get(vid);
      if (!v) continue;
      if (dir.x * dir.x + dir.y * dir.y + dir.z * dir.z < 1e-8) {
        dir.y = 1;
      } else {
        vec3Normalize(dir, dir);
      }
      const safeDist =
        Math.abs(distance) < 0.001 ? (distance < 0 ? -0.001 : 0.001) : distance;
      const nv = mesh.addVertex(
        v.x + dir.x * safeDist,
        v.y + dir.y * safeDist,
        v.z + dir.z * safeDist,
      );
      oldToNew.set(vid, nv.id);
    }

    const newEdgeIds: EntityId[] = [];
    for (const item of boundaryTargets) {
      const a = item.he.originVertexId;
      const b = item.he.targetVertexId;
      const na = oldToNew.get(a);
      const nb = oldToNew.get(b);
      if (na === undefined || nb === undefined) continue;
      // Twin with a->b is b->a
      mesh.addFace([b, a, na, nb], item.smooth);
      const newEdgeId = findEdgeIdBetween(mesh, na, nb);
      if (newEdgeId !== null) newEdgeIds.push(newEdgeId);
    }

    mesh.cleanupUnusedTopology(true);
    return {
      applied: true,
      nextSelectionMode: 'edge',
      selectedVertexIds: [],
      selectedEdgeIds: newEdgeIds,
      selectedFaceIds: [],
    };
  }

  return emptyResult('Экструзия поддерживается в режимах «Грани» и «Рёбра».');
}

/**
 * 2. INSET:
 * Creates an inner inset face (or region) connected by a ring of border quads.
 */
export function insetSelection(
  mesh: HalfEdgeMesh,
  selection: SelectionState,
  amount = 0.25,
  depth = 0,
): ModelingResult {
  if (selection.mode !== 'face' || selection.selectedFaceIds.size === 0) {
    return emptyResult('Выберите хотя бы одну грань для инсета.');
  }

  const selectedFaces = new Set<EntityId>();
  for (const fid of selection.selectedFaceIds) {
    if (mesh.faces.has(fid)) selectedFaces.add(fid);
  }
  if (selectedFaces.size === 0) return emptyResult('Грани не найдены.');

  const clampedAmount = Math.max(0.001, Math.min(0.95, amount));

  // Gather boundary half-edges and faces
  const boundaryLoopHes: HalfEdge[] = [];
  const savedFaces: Array<{ verts: EntityId[]; smooth: boolean }> = [];
  const avgNormal = vec3(0, 0, 0);
  const regionVerts = new Set<EntityId>();

  for (const fid of selectedFaces) {
    const f = mesh.faces.get(fid)!;
    const verts = mesh.getFaceVertexIds(fid);
    savedFaces.push({ verts, smooth: f.smooth });
    for (const vid of verts) regionVerts.add(vid);
    avgNormal.x += f.normal.x;
    avgNormal.y += f.normal.y;
    avgNormal.z += f.normal.z;

    let currId = f.halfEdgeId;
    const startId = currId;
    let guard = 0;
    do {
      const he = mesh.halfEdges.get(currId);
      if (!he) break;
      const twin = he.twinId !== -1 ? mesh.halfEdges.get(he.twinId) : undefined;
      if (!twin || !selectedFaces.has(twin.faceId)) {
        boundaryLoopHes.push(he);
      }
      currId = he.nextId;
      guard++;
    } while (currId !== startId && guard < f.degree + 4);
  }

  if (boundaryLoopHes.length === 0) {
    return emptyResult('Для инсета выберите не все грани замкнутого меша.');
  }

  if (avgNormal.x * avgNormal.x + avgNormal.y * avgNormal.y + avgNormal.z * avgNormal.z < 1e-8) {
    avgNormal.y = 1;
  } else {
    vec3Normalize(avgNormal, avgNormal);
  }

  // Compute centroid of boundary vertices as fallback target
  const centroid = vec3(0, 0, 0);
  const boundaryVerts = new Set<EntityId>();
  for (const he of boundaryLoopHes) {
    boundaryVerts.add(he.originVertexId);
    boundaryVerts.add(he.targetVertexId);
  }
  for (const vid of boundaryVerts) {
    const v = mesh.vertices.get(vid)!;
    centroid.x += v.x;
    centroid.y += v.y;
    centroid.z += v.z;
  }
  centroid.x /= boundaryVerts.size;
  centroid.y /= boundaryVerts.size;
  centroid.z /= boundaryVerts.size;

  // Compute incoming and outgoing boundary half-edges for each boundary vertex for mitered inset
  const inBoundaryByV = new Map<EntityId, HalfEdge[]>();
  const outBoundaryByV = new Map<EntityId, HalfEdge[]>();
  let avgEdgeLen = 0;
  for (const he of boundaryLoopHes) {
    const va = mesh.vertices.get(he.originVertexId)!;
    const vb = mesh.vertices.get(he.targetVertexId)!;
    avgEdgeLen += Math.hypot(vb.x - va.x, vb.y - va.y, vb.z - va.z);

    let inList = inBoundaryByV.get(he.targetVertexId);
    if (!inList) {
      inList = [];
      inBoundaryByV.set(he.targetVertexId, inList);
    }
    inList.push(he);

    let outList = outBoundaryByV.get(he.originVertexId);
    if (!outList) {
      outList = [];
      outBoundaryByV.set(he.originVertexId, outList);
    }
    outList.push(he);
  }
  avgEdgeLen /= boundaryLoopHes.length;

  const oldToNew = new Map<EntityId, EntityId>();
  for (const vid of boundaryVerts) {
    const v = mesh.vertices.get(vid)!;
    const ins = inBoundaryByV.get(vid);
    const outs = outBoundaryByV.get(vid);

    let targetPos: Vec3 | null = null;

    if (ins && outs && ins.length === 1 && outs.length === 1) {
      const p = mesh.vertices.get(ins[0].originVertexId)!;
      const q = mesh.vertices.get(outs[0].targetVertexId)!;
      const faceN = mesh.faces.get(ins[0].faceId)?.normal ?? avgNormal;

      const e1 = vec3(v.x - p.x, v.y - p.y, v.z - p.z);
      const e2 = vec3(q.x - v.x, q.y - v.y, q.z - v.z);
      const len1 = Math.hypot(e1.x, e1.y, e1.z);
      const len2 = Math.hypot(e2.x, e2.y, e2.z);

      if (len1 > 1e-6 && len2 > 1e-6) {
        e1.x /= len1; e1.y /= len1; e1.z /= len1;
        e2.x /= len2; e2.y /= len2; e2.z /= len2;

        // Inward edge normal: N x e
        const n1 = vec3(
          faceN.y * e1.z - faceN.z * e1.y,
          faceN.z * e1.x - faceN.x * e1.z,
          faceN.x * e1.y - faceN.y * e1.x,
        );
        const n2 = vec3(
          faceN.y * e2.z - faceN.z * e2.y,
          faceN.z * e2.x - faceN.x * e2.z,
          faceN.x * e2.y - faceN.y * e2.x,
        );
        const bx = n1.x + n2.x;
        const by = n1.y + n2.y;
        const bz = n1.z + n2.z;
        const bLen = Math.hypot(bx, by, bz);

        if (bLen > 1e-5) {
          const ux = bx / bLen;
          const uy = by / bLen;
          const uz = bz / bLen;
          const cosHalf = Math.max(0.35, ux * n1.x + uy * n1.y + uz * n1.z);
          const insetDist = (clampedAmount * 0.44 * Math.min(len1, len2, avgEdgeLen)) / cosHalf;
          targetPos = {
            x: v.x + ux * insetDist + avgNormal.x * depth,
            y: v.y + uy * insetDist + avgNormal.y * depth,
            z: v.z + uz * insetDist + avgNormal.z * depth,
          };
        }
      }
    }

    if (!targetPos) {
      targetPos = {
        x: v.x + (centroid.x - v.x) * clampedAmount * 0.55 + avgNormal.x * depth,
        y: v.y + (centroid.y - v.y) * clampedAmount * 0.55 + avgNormal.y * depth,
        z: v.z + (centroid.z - v.z) * clampedAmount * 0.55 + avgNormal.z * depth,
      };
    }

    const nv = mesh.addVertex(targetPos.x, targetPos.y, targetPos.z);
    oldToNew.set(vid, nv.id);
  }

  // Offset strictly interior vertices by depth if any
  for (const vid of regionVerts) {
    if (!boundaryVerts.has(vid)) {
      const v = mesh.vertices.get(vid)!;
      v.x += avgNormal.x * depth;
      v.y += avgNormal.y * depth;
      v.z += avgNormal.z * depth;
      oldToNew.set(vid, vid);
    }
  }

  const boundarySpecs = boundaryLoopHes.map((he) => ({
    a: he.originVertexId,
    b: he.targetVertexId,
    smooth: mesh.faces.get(he.faceId)?.smooth ?? false,
  }));

  for (const fid of selectedFaces) {
    mesh.removeFace(fid);
  }

  const newInnerFaces: EntityId[] = [];
  for (const sf of savedFaces) {
    const mapped = sf.verts.map((id) => oldToNew.get(id) ?? id);
    const nf = mesh.addFace(mapped, sf.smooth);
    newInnerFaces.push(nf.id);
  }

  for (const bs of boundarySpecs) {
    const na = oldToNew.get(bs.a) ?? bs.a;
    const nb = oldToNew.get(bs.b) ?? bs.b;
    mesh.addFace([bs.a, bs.b, nb, na], bs.smooth);
  }

  mesh.cleanupUnusedTopology(true);
  return {
    applied: true,
    nextSelectionMode: 'face',
    selectedVertexIds: [],
    selectedEdgeIds: [],
    selectedFaceIds: newInnerFaces,
  };
}

/**
 * 3. BEVEL:
 * - Vertex mode: vertex chamfer replacing corners with polygons
 * - Edge / Face mode: bevels selected edges (or face region boundary edges) into bevel quads + corner caps
 */
export function bevelSelection(
  mesh: HalfEdgeMesh,
  selection: SelectionState,
  width = 0.14,
): ModelingResult {
  const clampedWidth = Math.max(0.001, Math.min(0.49, width));

  if (selection.mode === 'vertex') {
    const targetVerts = Array.from(selection.selectedVertexIds).filter((id) =>
      mesh.vertices.has(id),
    );
    if (targetVerts.length === 0) {
      return emptyResult('Выберите хотя бы одну вершину для фаски.');
    }

    const newSelectedFaces: EntityId[] = [];
    for (const vid of targetVerts) {
      const v = mesh.vertices.get(vid);
      if (!v) continue;
      const fan = getVertexOutgoingFan(mesh, vid);
      if (fan.length < 3) continue;

      // Require closed fan for clean vertex chamfer
      const lastFan = fan[fan.length - 1];
      const firstPrev = mesh.halfEdges.get(fan[0].prevId);
      if (!firstPrev || firstPrev.twinId === -1) continue;

      const edgeNewVert = new Map<EntityId, EntityId>();
      const chamferLoop: EntityId[] = [];

      // Walk fan in reverse (CW from outside -> CCW chamfer face matches outward normal!)
      for (let i = 0; i < fan.length; i++) {
        const he = fan[i];
        const target = mesh.vertices.get(he.targetVertexId)!;
        const dx = target.x - v.x;
        const dy = target.y - v.y;
        const dz = target.z - v.z;
        const len = Math.hypot(dx, dy, dz);
        const d = Math.min(clampedWidth, len * 0.42);
        const t = len > 1e-6 ? d / len : 0.2;
        const nv = mesh.addVertex(v.x + dx * t, v.y + dy * t, v.z + dz * t);
        edgeNewVert.set(he.edgeId, nv.id);
        chamferLoop.push(nv.id);
      }

      // Capture incident faces before removing
      const savedFaces: Array<{ id: EntityId; verts: EntityId[]; smooth: boolean }> = [];
      for (let i = 0; i < fan.length; i++) {
        const heOut = fan[i];
        const f = mesh.faces.get(heOut.faceId);
        if (!f) continue;
        const heIn = mesh.halfEdges.get(heOut.prevId)!;
        const oldVerts = mesh.getFaceVertexIds(f.id);
        const idx = oldVerts.indexOf(vid);
        if (idx === -1) continue;

        const vIn = edgeNewVert.get(heIn.edgeId)!;
        const vOut = edgeNewVert.get(heOut.edgeId)!;
        const nextVerts = [
          ...oldVerts.slice(0, idx),
          vIn,
          vOut,
          ...oldVerts.slice(idx + 1),
        ];
        savedFaces.push({ id: f.id, verts: nextVerts, smooth: f.smooth });
      }

      for (const sf of savedFaces) {
        mesh.removeFace(sf.id);
      }
      for (const sf of savedFaces) {
        mesh.addFace(sf.verts, sf.smooth);
      }
      if (chamferLoop.length >= 3) {
        // Fan order already winds outward CCW matching surrounding twin edges
        const cf = mesh.addFace(chamferLoop, false);
        newSelectedFaces.push(cf.id);
      }
      void lastFan;
    }

    mesh.cleanupUnusedTopology(true);
    if (newSelectedFaces.length === 0) {
      return emptyResult('Не удалось построить фаску для выбранных вершин.');
    }
    return {
      applied: true,
      nextSelectionMode: 'face',
      selectedVertexIds: [],
      selectedEdgeIds: [],
      selectedFaceIds: newSelectedFaces,
    };
  }

  // Edge or Face boundary bevel
  const beveledEdges = new Set<EntityId>();
  if (selection.mode === 'edge') {
    for (const eid of selection.selectedEdgeIds) {
      const e = mesh.edges.get(eid);
      if (!e) continue;
      const he = mesh.halfEdges.get(e.halfEdgeId);
      if (he && he.twinId !== -1) beveledEdges.add(eid);
    }
  } else if (selection.mode === 'face') {
    const selFaces = selection.selectedFaceIds;
    for (const fid of selFaces) {
      const f = mesh.faces.get(fid);
      if (!f) continue;
      let currId = f.halfEdgeId;
      const startId = currId;
      let guard = 0;
      do {
        const he = mesh.halfEdges.get(currId);
        if (!he) break;
        const twin = he.twinId !== -1 ? mesh.halfEdges.get(he.twinId) : undefined;
        if (twin && !selFaces.has(twin.faceId)) {
          beveledEdges.add(he.edgeId);
        }
        currId = he.nextId;
        guard++;
      } while (currId !== startId && guard < f.degree + 4);
    }
  }

  if (beveledEdges.size === 0) {
    return emptyResult('Выберите внутренние рёбра (или грань) для фаски.');
  }

  // Collect all vertices touched by at least one beveled edge
  const touchedVertices = new Set<EntityId>();
  const edgeSnapshots: Array<{
    edgeId: EntityId;
    a: EntityId;
    b: EntityId;
    faceL: EntityId;
    faceR: EntityId;
    smooth: boolean;
  }> = [];

  for (const eid of beveledEdges) {
    const e = mesh.edges.get(eid)!;
    const he = mesh.halfEdges.get(e.halfEdgeId)!;
    const twin = mesh.halfEdges.get(he.twinId)!;
    touchedVertices.add(he.originVertexId);
    touchedVertices.add(he.targetVertexId);
    edgeSnapshots.push({
      edgeId: eid,
      a: he.originVertexId,
      b: he.targetVertexId,
      faceL: he.faceId,
      faceR: twin.faceId,
      smooth: false,
    });
  }

  // Key: `${faceId}:${vertexId}` -> corner vertex used by faceId at vertexId
  const faceCornerVert = new Map<string, EntityId>();
  // Key: `${edgeId}:${vertexId}` -> vertex slid along unbeveled edgeId away from vertexId
  const edgeSlideVert = new Map<string, EntityId>();
  // For each touched vertex, store ordered fan faces & corners for corner cap generation
  const cornerCapPolys: EntityId[][] = [];
  // For each face replacement, collect old faces touching any touchedVertex
  const affectedFaces = new Set<EntityId>();

  for (const vid of touchedVertices) {
    const v = mesh.vertices.get(vid)!;
    const fan = getVertexOutgoingFan(mesh, vid);
    if (fan.length < 3) {
      return emptyResult('Фаска требует замкнутого окружения вершин.');
    }

    // Check max safe slide distance across all incident edges of vid
    let minLen = Infinity;
    for (const he of fan) {
      const t = mesh.vertices.get(he.targetVertexId)!;
      const l = Math.hypot(t.x - v.x, t.y - v.y, t.z - v.z);
      if (l < minLen) minLen = l;
    }
    const d = Math.min(clampedWidth, minLen * 0.40);

    const helperDir = (heOut: HalfEdge): Vec3 => {
      const t = mesh.vertices.get(heOut.targetVertexId)!;
      const vx = t.x - v.x;
      const vy = t.y - v.y;
      const vz = t.z - v.z;
      const len = Math.hypot(vx, vy, vz) || 1;
      return vec3(vx / len, vy / len, vz / len);
    };

    const getOrCreateEdgeSlide = (heOut: HalfEdge): EntityId => {
      const key = `${heOut.edgeId}:${vid}`;
      const existing = edgeSlideVert.get(key);
      if (existing !== undefined) return existing;
      const dir = helperDir(heOut);
      const nv = mesh.addVertex(v.x + dir.x * d, v.y + dir.y * d, v.z + dir.z * d);
      edgeSlideVert.set(key, nv.id);
      return nv.id;
    };

    let beveledIncidentCount = 0;
    const capCandidates: EntityId[] = [];

    for (let i = 0; i < fan.length; i++) {
      const heOut = fan[i];
      const heIn = mesh.halfEdges.get(heOut.prevId)!;
      affectedFaces.add(heOut.faceId);

      const inBev = beveledEdges.has(heIn.edgeId);
      const outBev = beveledEdges.has(heOut.edgeId);

      if (outBev) beveledIncidentCount++;

      if (inBev && outBev) {
        const heInTwin = mesh.halfEdges.get(heIn.twinId)!;
        const d1 = helperDir(heInTwin);
        const d2 = helperDir(heOut);
        const nv = mesh.addVertex(
          v.x + (d1.x + d2.x) * d,
          v.y + (d1.y + d2.y) * d,
          v.z + (d1.z + d2.z) * d,
        );
        faceCornerVert.set(`${heOut.faceId}:${vid}`, nv.id);
        capCandidates.push(nv.id);
      } else if (inBev && !outBev) {
        const nvId = getOrCreateEdgeSlide(heOut);
        faceCornerVert.set(`${heOut.faceId}:${vid}`, nvId);
        capCandidates.push(nvId);
      } else if (!inBev && outBev) {
        const heInTwin = mesh.halfEdges.get(heIn.twinId)!;
        const nvId = getOrCreateEdgeSlide(heInTwin);
        faceCornerVert.set(`${heOut.faceId}:${vid}`, nvId);
        capCandidates.push(nvId);
      } else {
        // Both incident edges unbeveled: if this face keeps vid on at least one side, vid belongs in capCandidates
        capCandidates.push(vid);
      }
    }

    // Deduplicate adjacent identical IDs in capCandidates (and remove vid if surrounding slides collapsed directly)
    const dedupCap: EntityId[] = [];
    for (const id of capCandidates) {
      if (dedupCap.length === 0 || dedupCap[dedupCap.length - 1] !== id) {
        dedupCap.push(id);
      }
    }
    if (dedupCap.length >= 2 && dedupCap[0] === dedupCap[dedupCap.length - 1]) {
      dedupCap.pop();
    }

    // Only keep `vid` in dedupCap if at least one unbeveled face actually retains `vid`
    const filteredCap = dedupCap.filter((id, idx) => {
      if (id !== vid) return true;
      // Find whether an unbeveled face at vid only has slide on one edge (meaning vid stays in its loop)
      let retainsVid = false;
      for (const heOut of fan) {
        const heIn = mesh.halfEdges.get(heOut.prevId)!;
        if (beveledEdges.has(heIn.edgeId) || beveledEdges.has(heOut.edgeId)) continue;
        const hasSlideIn = edgeSlideVert.has(`${heIn.edgeId}:${vid}`);
        const hasSlideOut = edgeSlideVert.has(`${heOut.edgeId}:${vid}`);
        if (!(hasSlideIn && hasSlideOut)) {
          retainsVid = true;
          break;
        }
      }
      void idx;
      return retainsVid;
    });

    if (beveledIncidentCount >= 2 && filteredCap.length >= 3) {
      cornerCapPolys.push(filteredCap);
    }
  }

  // Save replacement vertex loops for every affected existing face
  const faceReplacements: Array<{ oldId: EntityId; verts: EntityId[]; smooth: boolean }> = [];
  for (const fid of affectedFaces) {
    const f = mesh.faces.get(fid)!;
    const oldVerts = mesh.getFaceVertexIds(fid);
    const nextVerts: EntityId[] = [];

    let currId = f.halfEdgeId;
    const startId = currId;
    let guard = 0;
    do {
      const heOut = mesh.halfEdges.get(currId)!;
      const vid = heOut.originVertexId;

      if (!touchedVertices.has(vid)) {
        nextVerts.push(vid);
      } else {
        const cornerId = faceCornerVert.get(`${fid}:${vid}`);
        if (cornerId !== undefined) {
          nextVerts.push(cornerId);
        } else {
          const heIn = mesh.halfEdges.get(heOut.prevId)!;
          const slideIn = edgeSlideVert.get(`${heIn.edgeId}:${vid}`);
          const slideOut = edgeSlideVert.get(`${heOut.edgeId}:${vid}`);
          if (slideIn !== undefined && slideOut !== undefined) {
            nextVerts.push(slideIn, slideOut);
          } else if (slideIn !== undefined) {
            nextVerts.push(slideIn, vid);
          } else if (slideOut !== undefined) {
            nextVerts.push(vid, slideOut);
          } else {
            nextVerts.push(vid);
          }
        }
      }

      currId = heOut.nextId;
      guard++;
    } while (currId !== startId && guard < oldVerts.length + 4);

    faceReplacements.push({ oldId: fid, verts: nextVerts, smooth: f.smooth });
  }

  // Build bevel faces for each beveled edge
  const collectBridgeChain = (
    vid: EntityId,
    startFaceId: EntityId,
    endFaceId: EntityId,
  ): EntityId[] => {
    const cStart = faceCornerVert.get(`${startFaceId}:${vid}`)!;
    const cEnd = faceCornerVert.get(`${endFaceId}:${vid}`)!;
    if (cStart === cEnd) return [cStart];

    const fan = getVertexOutgoingFan(mesh, vid);
    let bevCount = 0;
    let hasUnmergedVid = false;
    for (const heOut of fan) {
      if (beveledEdges.has(heOut.edgeId)) bevCount++;
      const heIn = mesh.halfEdges.get(heOut.prevId)!;
      if (!beveledEdges.has(heIn.edgeId) && !beveledEdges.has(heOut.edgeId)) {
        if (
          !(edgeSlideVert.has(`${heIn.edgeId}:${vid}`) && edgeSlideVert.has(`${heOut.edgeId}:${vid}`))
        ) {
          hasUnmergedVid = true;
        }
      }
    }

    // When only 1 beveled edge meets a >= 4-valent vertex, the bevel polygon bridges [cStart, vid, cEnd]
    if (bevCount === 1 && hasUnmergedVid) {
      return [cStart, vid, cEnd];
    }
    return [cStart, cEnd];
  };

  const bevelQuadPolys: EntityId[][] = [];
  for (const es of edgeSnapshots) {
    const chainA = collectBridgeChain(es.a, es.faceL, es.faceR);
    const chainB = collectBridgeChain(es.b, es.faceR, es.faceL);
    const poly = [...chainA, ...chainB];
    const cleanPoly: EntityId[] = [];
    for (const id of poly) {
      if (cleanPoly.length === 0 || cleanPoly[cleanPoly.length - 1] !== id) {
        cleanPoly.push(id);
      }
    }
    if (cleanPoly.length >= 2 && cleanPoly[0] === cleanPoly[cleanPoly.length - 1]) {
      cleanPoly.pop();
    }
    if (cleanPoly.length >= 3) {
      bevelQuadPolys.push(cleanPoly);
    }
  }

  for (const fr of faceReplacements) {
    mesh.removeFace(fr.oldId);
  }
  for (const fr of faceReplacements) {
    mesh.addFace(fr.verts, fr.smooth);
  }

  const createdBevelFaces: EntityId[] = [];
  for (const poly of bevelQuadPolys) {
    const f = mesh.addFace(poly, false);
    createdBevelFaces.push(f.id);
  }
  for (const cap of cornerCapPolys) {
    const f = mesh.addFace(cap, false);
    createdBevelFaces.push(f.id);
  }

  mesh.cleanupUnusedTopology(true);
  return {
    applied: true,
    nextSelectionMode: 'face',
    selectedVertexIds: [],
    selectedEdgeIds: [],
    selectedFaceIds: createdBevelFaces,
  };
}

/**
 * 4. LOOP CUT & SLIDE:
 * Walks the quad edge-ring perpendicular to the selected edge and splits every ring edge.
 */
export function loopCutSelection(
  mesh: HalfEdgeMesh,
  selection: SelectionState,
  slide = 0.5,
): ModelingResult {
  if (selection.mode !== 'edge' || selection.selectedEdgeIds.size === 0) {
    return emptyResult('Выберите ребро для построения разреза петли (Loop Cut).');
  }

  const t = Math.max(0.001, Math.min(0.999, slide));
  const startEdgeId = Array.from(selection.selectedEdgeIds).find((id) => mesh.edges.has(id));
  if (startEdgeId === undefined) return emptyResult('Ребро не найдено.');

  const startEdge = mesh.edges.get(startEdgeId)!;
  const startHe = mesh.halfEdges.get(startEdge.halfEdgeId)!;

  // Ordered ring of half-edges pointing consistently across the strip
  const ringSplitVert = new Map<EntityId, EntityId>(); // edgeId -> midVertexId
  const edgeOrderList: Array<{ edgeId: EntityId; va: EntityId; vb: EntityId }> = [];
  const visitedEdges = new Set<EntityId>();

  const walkDirection = (initialHe: HalfEdge, forward: boolean) => {
    let curr: HalfEdge | undefined = initialHe;
    let guard = 0;
    const maxGuard = mesh.edges.size + 4;
    while (curr && !visitedEdges.has(curr.edgeId) && guard < maxGuard) {
      guard++;
      visitedEdges.add(curr.edgeId);
      // Maintain consistent va -> vb direction for `slide` parameter across the strip
      edgeOrderList.push({
        edgeId: curr.edgeId,
        va: forward ? curr.originVertexId : curr.targetVertexId,
        vb: forward ? curr.targetVertexId : curr.originVertexId,
      });

      const f = mesh.faces.get(curr.faceId);
      if (!f || f.degree !== 4) break;
      const opp = mesh.halfEdges.get(mesh.halfEdges.get(curr.nextId)!.nextId);
      if (!opp) break;
      if (opp.twinId === -1) {
        // Also record the opposite boundary edge on the end of an open strip
        if (!visitedEdges.has(opp.edgeId)) {
          visitedEdges.add(opp.edgeId);
          edgeOrderList.push({
            edgeId: opp.edgeId,
            va: forward ? opp.targetVertexId : opp.originVertexId,
            vb: forward ? opp.originVertexId : opp.targetVertexId,
          });
        }
        break;
      }
      curr = mesh.halfEdges.get(opp.twinId);
    }
  };

  walkDirection(startHe, true);
  if (startHe.twinId !== -1) {
    const oppHe = mesh.halfEdges.get(startHe.twinId)!;
    const oppFace = mesh.faces.get(oppHe.faceId);
    if (oppFace && oppFace.degree === 4) {
      const oppAcross = mesh.halfEdges.get(mesh.halfEdges.get(oppHe.nextId)!.nextId);
      if (oppAcross && oppAcross.twinId !== -1) {
        const nextDirHe = mesh.halfEdges.get(oppAcross.twinId);
        if (nextDirHe && !visitedEdges.has(nextDirHe.edgeId)) {
          walkDirection(nextDirHe, false);
        }
      } else if (oppAcross && !visitedEdges.has(oppAcross.edgeId)) {
        visitedEdges.add(oppAcross.edgeId);
        edgeOrderList.push({
          edgeId: oppAcross.edgeId,
          va: oppAcross.originVertexId,
          vb: oppAcross.targetVertexId,
        });
      }
    }
  }

  if (edgeOrderList.length === 0) {
    return emptyResult('Не удалось построить петлю рёбер.');
  }

  // Create split vertices on every ring edge
  for (const item of edgeOrderList) {
    const va = mesh.vertices.get(item.va)!;
    const vb = mesh.vertices.get(item.vb)!;
    const mv = mesh.addVertex(
      va.x + (vb.x - va.x) * t,
      va.y + (vb.y - va.y) * t,
      va.z + (vb.z - va.z) * t,
    );
    ringSplitVert.set(item.edgeId, mv.id);
  }

  // Find all faces touched by any split edge
  const splitFacePairs: Array<{ v0: EntityId; v1: EntityId }> = [];
  const facesToReplace: Array<{
    oldId: EntityId;
    newPolys: EntityId[][];
    smooth: boolean;
  }> = [];

  for (const face of mesh.faces.values()) {
    const fHes: HalfEdge[] = [];
    let currId = face.halfEdgeId;
    const sId = currId;
    let guard = 0;
    do {
      const he = mesh.halfEdges.get(currId)!;
      fHes.push(he);
      currId = he.nextId;
      guard++;
    } while (currId !== sId && guard < face.degree + 4);

    const splitIndices: number[] = [];
    for (let i = 0; i < fHes.length; i++) {
      if (ringSplitVert.has(fHes[i].edgeId)) {
        splitIndices.push(i);
      }
    }

    if (splitIndices.length === 0) continue;

    if (face.degree === 4 && splitIndices.length === 2 && Math.abs(splitIndices[1] - splitIndices[0]) === 2) {
      // Split quad cleanly across the two opposite split edges
      const i0 = splitIndices[0];
      const i1 = splitIndices[1];
      const he0 = fHes[i0];
      const he1 = fHes[i1];
      const m0 = ringSplitVert.get(he0.edgeId)!;
      const m1 = ringSplitVert.get(he1.edgeId)!;

      const a = he0.originVertexId;
      const b = he0.targetVertexId;
      const c = he1.originVertexId;
      const d = he1.targetVertexId;

      facesToReplace.push({
        oldId: face.id,
        newPolys: [
          [a, m0, m1, d],
          [m0, b, c, m1],
        ],
        smooth: face.smooth,
      });
      splitFacePairs.push({ v0: m0, v1: m1 });
    } else {
      // Non-quad (e.g. cylinder n-gon cap) touching split edge(s): insert split vertices in place to keep mesh watertight!
      const expanded: EntityId[] = [];
      for (let i = 0; i < fHes.length; i++) {
        const he = fHes[i];
        expanded.push(he.originVertexId);
        const mv = ringSplitVert.get(he.edgeId);
        if (mv !== undefined) expanded.push(mv);
      }
      facesToReplace.push({
        oldId: face.id,
        newPolys: [expanded],
        smooth: face.smooth,
      });
    }
  }

  for (const fr of facesToReplace) {
    mesh.removeFace(fr.oldId);
  }
  for (const fr of facesToReplace) {
    for (const poly of fr.newPolys) {
      mesh.addFace(poly, fr.smooth);
    }
  }

  mesh.cleanupUnusedTopology(true);

  const newLoopEdgeIds: EntityId[] = [];
  for (const pair of splitFacePairs) {
    const eid = findEdgeIdBetween(mesh, pair.v0, pair.v1);
    if (eid !== null) newLoopEdgeIds.push(eid);
  }

  return {
    applied: true,
    nextSelectionMode: 'edge',
    selectedVertexIds: [],
    selectedEdgeIds: newLoopEdgeIds,
    selectedFaceIds: [],
  };
}

/**
 * 5. MERGE:
 * - Vertex mode (>= 2 selected): merges selected vertices into their centroid
 * - Edge mode (>= 1 selected): collapses each connected component of selected edges to midpoint
 * - Face mode (>= 1 selected): collapses selected faces to centroid
 */
export function mergeSelection(
  mesh: HalfEdgeMesh,
  selection: SelectionState,
): ModelingResult {
  const groups: Array<Set<EntityId>> = [];

  if (selection.mode === 'vertex') {
    const verts = new Set<EntityId>();
    for (const vid of selection.selectedVertexIds) {
      if (mesh.vertices.has(vid)) verts.add(vid);
    }
    if (verts.size < 2) {
      return emptyResult('Для объединения выберите минимум 2 вершины.');
    }
    groups.push(verts);
  } else if (selection.mode === 'edge') {
    // Group connected selected edges into components
    const adj = new Map<EntityId, Set<EntityId>>();
    for (const eid of selection.selectedEdgeIds) {
      const e = mesh.edges.get(eid);
      if (!e) continue;
      const he = mesh.halfEdges.get(e.halfEdgeId);
      if (!he) continue;
      if (!adj.has(he.originVertexId)) adj.set(he.originVertexId, new Set());
      if (!adj.has(he.targetVertexId)) adj.set(he.targetVertexId, new Set());
      adj.get(he.originVertexId)!.add(he.targetVertexId);
      adj.get(he.targetVertexId)!.add(he.originVertexId);
    }
    const visited = new Set<EntityId>();
    for (const vid of adj.keys()) {
      if (visited.has(vid)) continue;
      const comp = new Set<EntityId>();
      const queue = [vid];
      visited.add(vid);
      while (queue.length > 0) {
        const cur = queue.pop()!;
        comp.add(cur);
        for (const nxt of adj.get(cur) ?? []) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
      if (comp.size >= 2) groups.push(comp);
    }
    if (groups.length === 0) {
      return emptyResult('Выберите хотя бы одно ребро для схлопывания.');
    }
  } else if (selection.mode === 'face') {
    const verts = new Set<EntityId>();
    for (const fid of selection.selectedFaceIds) {
      if (!mesh.faces.has(fid)) continue;
      for (const vid of mesh.getFaceVertexIds(fid)) {
        verts.add(vid);
      }
    }
    if (verts.size < 2) {
      return emptyResult('Выберите грань для объединения.');
    }
    groups.push(verts);
  } else {
    return emptyResult('Выберите вершины, рёбра или грани для объединения.');
  }

  const remap = new Map<EntityId, EntityId>();
  const targetVertexIds: EntityId[] = [];

  for (const group of groups) {
    const ids = Array.from(group);
    let sx = 0, sy = 0, sz = 0;
    for (const vid of ids) {
      const v = mesh.vertices.get(vid)!;
      sx += v.x;
      sy += v.y;
      sz += v.z;
    }
    const keepId = ids[0];
    const keepV = mesh.vertices.get(keepId)!;
    keepV.x = sx / ids.length;
    keepV.y = sy / ids.length;
    keepV.z = sz / ids.length;

    for (const vid of ids) {
      remap.set(vid, keepId);
    }
    targetVertexIds.push(keepId);
  }

  // Rebuild affected faces cleanly
  const affectedFaces: Array<{
    oldId: EntityId;
    nextVerts: EntityId[];
    smooth: boolean;
  }> = [];

  for (const face of mesh.faces.values()) {
    const verts = mesh.getFaceVertexIds(face.id);
    if (!verts.some((id) => remap.has(id))) continue;

    const mapped: EntityId[] = [];
    for (const vid of verts) {
      const r = remap.get(vid) ?? vid;
      if (mapped.length === 0 || mapped[mapped.length - 1] !== r) {
        mapped.push(r);
      }
    }
    if (mapped.length >= 2 && mapped[0] === mapped[mapped.length - 1]) {
      mapped.pop();
    }

    affectedFaces.push({
      oldId: face.id,
      nextVerts: mapped,
      smooth: face.smooth,
    });
  }

  for (const af of affectedFaces) {
    mesh.removeFace(af.oldId);
  }

  const existingEdgeSignatures = new Set<string>();
  for (const he of mesh.halfEdges.values()) {
    existingEdgeSignatures.add(`${he.originVertexId}->${he.targetVertexId}`);
  }

  for (const af of affectedFaces) {
    if (af.nextVerts.length < 3) continue;
    // Prevent duplicate directed edges when collapsing creates degenerate opposing faces
    let conflicts = false;
    for (let i = 0; i < af.nextVerts.length; i++) {
      const u = af.nextVerts[i];
      const w = af.nextVerts[(i + 1) % af.nextVerts.length];
      if (u === w || existingEdgeSignatures.has(`${u}->${w}`)) {
        conflicts = true;
        break;
      }
    }
    if (conflicts) continue;

    mesh.addFace(af.nextVerts, af.smooth);
    for (let i = 0; i < af.nextVerts.length; i++) {
      const u = af.nextVerts[i];
      const w = af.nextVerts[(i + 1) % af.nextVerts.length];
      existingEdgeSignatures.add(`${u}->${w}`);
    }
  }

  mesh.cleanupUnusedTopology(true);
  return {
    applied: true,
    nextSelectionMode: 'vertex',
    selectedVertexIds: targetVertexIds.filter((id) => mesh.vertices.has(id)),
    selectedEdgeIds: [],
    selectedFaceIds: [],
  };
}

/**
 * 6. DELETE:
 * - Face mode: removes selected faces and orphaned topology
 * - Edge mode: removes faces incident to selected edges and orphaned topology
 * - Vertex mode: removes faces incident to selected vertices and orphaned topology
 */
export function deleteMeshSelection(
  mesh: HalfEdgeMesh,
  selection: SelectionState,
): ModelingResult {
  const facesToRemove = new Set<EntityId>();

  if (selection.mode === 'face') {
    for (const fid of selection.selectedFaceIds) {
      if (mesh.faces.has(fid)) facesToRemove.add(fid);
    }
  } else if (selection.mode === 'edge') {
    for (const eid of selection.selectedEdgeIds) {
      const edge = mesh.edges.get(eid);
      if (!edge) continue;
      const he = mesh.halfEdges.get(edge.halfEdgeId);
      if (!he) continue;
      if (he.faceId !== -1) facesToRemove.add(he.faceId);
      if (he.twinId !== -1) {
        const twin = mesh.halfEdges.get(he.twinId);
        if (twin && twin.faceId !== -1) facesToRemove.add(twin.faceId);
      }
    }
  } else if (selection.mode === 'vertex') {
    const selVerts = selection.selectedVertexIds;
    for (const face of mesh.faces.values()) {
      const verts = mesh.getFaceVertexIds(face.id);
      if (verts.some((vid) => selVerts.has(vid))) {
        facesToRemove.add(face.id);
      }
    }
  }

  if (facesToRemove.size === 0) {
    return emptyResult('Выберите элементы для удаления.');
  }

  if (facesToRemove.size >= mesh.faceCount) {
    return emptyResult('Нельзя удалить все грани меша. Удалите объект в списке объектов.');
  }

  for (const fid of facesToRemove) {
    mesh.removeFace(fid);
  }
  mesh.cleanupUnusedTopology(true);

  return {
    applied: true,
    nextSelectionMode: selection.mode,
    selectedVertexIds: [],
    selectedEdgeIds: [],
    selectedFaceIds: [],
  };
}

export function countOpenBoundaryEdges(mesh: HalfEdgeMesh): number {
  let count = 0;
  for (const he of mesh.halfEdges.values()) {
    if (he.twinId === -1) count++;
  }
  return count;
}

function collectBoundaryLoops(
  mesh: HalfEdgeMesh,
): Array<{ halfEdges: HalfEdge[]; vertexIds: EntityId[]; faceIds: Set<EntityId> }> {
  const openHes = Array.from(mesh.halfEdges.values()).filter((he) => he.twinId === -1);
  const byOrigin = new Map<EntityId, HalfEdge[]>();
  for (const he of openHes) {
    let list = byOrigin.get(he.originVertexId);
    if (!list) {
      list = [];
      byOrigin.set(he.originVertexId, list);
    }
    list.push(he);
  }

  const visited = new Set<EntityId>();
  const loops: Array<{ halfEdges: HalfEdge[]; vertexIds: EntityId[]; faceIds: Set<EntityId> }> = [];

  for (const start of openHes) {
    if (visited.has(start.id)) continue;
    const loopHes: HalfEdge[] = [];
    const vertexIds: EntityId[] = [];
    const faceIds = new Set<EntityId>();

    let curr: HalfEdge | undefined = start;
    let guard = 0;
    while (curr && !visited.has(curr.id) && guard < openHes.length + 2) {
      guard++;
      visited.add(curr.id);
      loopHes.push(curr);
      vertexIds.push(curr.originVertexId);
      if (curr.faceId !== -1) faceIds.add(curr.faceId);

      const candidates: HalfEdge[] = byOrigin.get(curr.targetVertexId) ?? [];
      curr = candidates.find((c) => !visited.has(c.id));
    }

    if (loopHes.length >= 3 && loopHes[loopHes.length - 1].targetVertexId === start.originVertexId) {
      loops.push({ halfEdges: loopHes, vertexIds, faceIds });
    }
  }

  return loops;
}

function computeFaceComponents(mesh: HalfEdgeMesh): Map<EntityId, number> {
  const compByFace = new Map<EntityId, number>();
  let nextComp = 0;

  for (const face of mesh.faces.values()) {
    if (compByFace.has(face.id)) continue;
    const compId = nextComp++;
    const queue = [face.id];
    compByFace.set(face.id, compId);

    while (queue.length > 0) {
      const fid = queue.pop()!;
      const f = mesh.faces.get(fid);
      if (!f) continue;

      let currId = f.halfEdgeId;
      const startId = currId;
      let guard = 0;
      do {
        const he = mesh.halfEdges.get(currId);
        if (!he) break;
        if (he.twinId !== -1) {
          const twin = mesh.halfEdges.get(he.twinId);
          if (twin && twin.faceId !== -1 && !compByFace.has(twin.faceId)) {
            compByFace.set(twin.faceId, compId);
            queue.push(twin.faceId);
          }
        }
        currId = he.nextId;
        guard++;
      } while (currId !== startId && guard < f.degree + 4);
    }
  }

  return compByFace;
}

function loopCentroid(mesh: HalfEdgeMesh, verts: ReadonlyArray<EntityId>): Vec3 {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < verts.length; i++) {
    const v = mesh.vertices.get(verts[i])!;
    sx += v.x;
    sy += v.y;
    sz += v.z;
  }
  const inv = verts.length > 0 ? 1 / verts.length : 1;
  return { x: sx * inv, y: sy * inv, z: sz * inv };
}

function canAddFaceCleanly(mesh: HalfEdgeMesh, verts: ReadonlyArray<EntityId>): boolean {
  if (verts.length < 3) return false;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    if (a === b) return false;
    if (mesh.hasDirectedEdge(a, b)) return false;
  }
  return true;
}

function bridgeLoopPair(
  mesh: HalfEdgeMesh,
  loopA: EntityId[],
  loopB: EntityId[],
): EntityId[] {
  // Given two boundary loops:
  // loopA runs in existing face direction a_0 -> a_1 -> ... (so twin wall needs a_{i+1} -> a_i)
  // loopB runs in existing face direction b_0 -> b_1 -> ... (so twin wall needs b_j -> b_{j-1}, i.e., reverse of loopB)
  const bRev = loopB.slice().reverse();
  const nA = loopA.length;
  const nB = bRev.length;

  // Choose cyclic offset on bRev minimizing total squared vertex distance
  let bestOffset = 0;
  let bestDistSq = Infinity;
  for (let off = 0; off < nB; off++) {
    let sum = 0;
    const sampleCount = Math.min(nA, nB);
    for (let k = 0; k < sampleCount; k++) {
      const va = mesh.vertices.get(loopA[Math.floor((k * nA) / sampleCount)])!;
      const vb = mesh.vertices.get(bRev[(Math.floor((k * nB) / sampleCount) + off) % nB])!;
      const dx = va.x - vb.x;
      const dy = va.y - vb.y;
      const dz = va.z - vb.z;
      sum += dx * dx + dy * dy + dz * dz;
    }
    if (sum < bestDistSq) {
      bestDistSq = sum;
      bestOffset = off;
    }
  }

  const alignedB: EntityId[] = [];
  for (let i = 0; i < nB; i++) {
    alignedB.push(bRev[(i + bestOffset) % nB]);
  }

  const created: EntityId[] = [];

  if (nA === nB) {
    for (let i = 0; i < nA; i++) {
      const next = (i + 1) % nA;
      const quad = [loopA[next], loopA[i], alignedB[i], alignedB[next]];
      if (canAddFaceCleanly(mesh, quad)) {
        created.push(mesh.addFace(quad, false).id);
      }
    }
    return created;
  }

  // General differing-degree zip bridge using normalized arc index
  let ia = 0;
  let ib = 0;
  while (ia < nA || ib < nB) {
    const aCur = loopA[ia % nA];
    const aNxt = loopA[(ia + 1) % nA];
    const bCur = alignedB[ib % nB];
    const bNxt = alignedB[(ib + 1) % nB];

    const progA = (ia + 1) / nA;
    const progB = (ib + 1) / nB;

    if (ia < nA && (ib >= nB || progA <= progB)) {
      const tri = [aNxt, aCur, bCur];
      if (canAddFaceCleanly(mesh, tri)) {
        created.push(mesh.addFace(tri, false).id);
      }
      ia++;
    } else if (ib < nB) {
      const tri = [aCur, bCur, bNxt];
      if (canAddFaceCleanly(mesh, tri)) {
        created.push(mesh.addFace(tri, false).id);
      }
      ib++;
    }
  }

  return created;
}

/**
 * 7. CLOSE OBJECT / FILL HOLES:
 * - Welds near-coincident open boundary seams
 * - Bridges disconnected flat surfaces into closed 3D shells (flipping single-sided inward planes if needed)
 * - Caps remaining open holes on 3D shells with outward-oriented faces
 */
export function closeMeshOpenings(mesh: HalfEdgeMesh): ModelingResult {
  const createdFaceIds: EntityId[] = [];
  let weldedAny = false;

  // Step 1: Weld near-coincident boundary vertices from separate faces/panels
  const boundaryVertIds = new Set<EntityId>();
  for (const he of mesh.halfEdges.values()) {
    if (he.twinId === -1) {
      boundaryVertIds.add(he.originVertexId);
      boundaryVertIds.add(he.targetVertexId);
    }
  }

  const incidentFaces = collectIncidentFacesByVertex(mesh);
  const bList = Array.from(boundaryVertIds);
  const weldRemap = new Map<EntityId, EntityId>();
  const weldEpsSq = 1e-3 * 1e-3;

  for (let i = 0; i < bList.length; i++) {
    const idA = bList[i];
    if (weldRemap.has(idA)) continue;
    const va = mesh.vertices.get(idA);
    if (!va) continue;
    const facesA = incidentFaces.get(idA) ?? new Set<EntityId>();

    for (let j = i + 1; j < bList.length; j++) {
      const idB = bList[j];
      if (weldRemap.has(idB)) continue;
      const vb = mesh.vertices.get(idB);
      if (!vb) continue;

      const dx = va.x - vb.x;
      const dy = va.y - vb.y;
      const dz = va.z - vb.z;
      if (dx * dx + dy * dy + dz * dz > weldEpsSq) continue;

      // Do not weld two vertices belonging to the same face
      const facesB = incidentFaces.get(idB) ?? new Set<EntityId>();
      let shareFace = false;
      for (const fid of facesB) {
        if (facesA.has(fid)) {
          shareFace = true;
          break;
        }
      }
      if (!shareFace) {
        weldRemap.set(idB, idA);
        weldedAny = true;
      }
    }
  }

  if (weldedAny) {
    const facesToRebuild: Array<{ oldId: EntityId; verts: EntityId[]; smooth: boolean }> = [];
    for (const face of mesh.faces.values()) {
      const verts = mesh.getFaceVertexIds(face.id);
      if (!verts.some((vid) => weldRemap.has(vid))) continue;
      const next: EntityId[] = [];
      for (const vid of verts) {
        const mapped = weldRemap.get(vid) ?? vid;
        if (next.length === 0 || next[next.length - 1] !== mapped) {
          next.push(mapped);
        }
      }
      if (next.length >= 2 && next[0] === next[next.length - 1]) next.pop();
      facesToRebuild.push({ oldId: face.id, verts: next, smooth: face.smooth });
    }
    for (const f of facesToRebuild) mesh.removeFace(f.oldId);
    for (const f of facesToRebuild) {
      if (canAddFaceCleanly(mesh, f.verts)) {
        mesh.addFace(f.verts, f.smooth);
      }
    }
    mesh.cleanupUnusedTopology(true);
  }

  // Step 2: Bridge disconnected open single-face or planar shells (e.g., object made of multiple planes)
  let loops = collectBoundaryLoops(mesh);
  let compByFace = computeFaceComponents(mesh);
  const compFaceCount = new Map<number, number>();
  for (const cid of compByFace.values()) {
    compFaceCount.set(cid, (compFaceCount.get(cid) ?? 0) + 1);
  }

  const getLoopComp = (loop: (typeof loops)[number]): number => {
    const firstFace = loop.faceIds.values().next().value;
    return firstFace !== undefined ? (compByFace.get(firstFace) ?? -1) : -1;
  };

  // Group single-face/open components that can be bridged directly into solids
  const disconnectedLoops = loops.filter((l) => {
    const cid = getLoopComp(l);
    return (compFaceCount.get(cid) ?? 0) === 1;
  });

  if (disconnectedLoops.length >= 2) {
    // Pair nearest disconnected single-face loops
    const usedLoopIdx = new Set<number>();
    for (let i = 0; i < disconnectedLoops.length; i++) {
      if (usedLoopIdx.has(i)) continue;
      const loopA = disconnectedLoops[i];
      const centA = loopCentroid(mesh, loopA.vertexIds);

      let bestJ = -1;
      let bestDist = Infinity;
      for (let j = i + 1; j < disconnectedLoops.length; j++) {
        if (usedLoopIdx.has(j)) continue;
        const loopB = disconnectedLoops[j];
        if (getLoopComp(loopA) === getLoopComp(loopB)) continue;
        const centB = loopCentroid(mesh, loopB.vertexIds);
        const d = Math.hypot(centB.x - centA.x, centB.y - centA.y, centB.z - centA.z);
        if (d < bestDist) {
          bestDist = d;
          bestJ = j;
        }
      }

      if (bestJ === -1 || bestDist < 1e-5) continue;
      usedLoopIdx.add(i);
      usedLoopIdx.add(bestJ);

      const loopB = disconnectedLoops[bestJ];
      const centB = loopCentroid(mesh, loopB.vertexIds);
      const dirAB = {
        x: centB.x - centA.x,
        y: centB.y - centA.y,
        z: centB.z - centA.z,
      };

      // Orient single-face shells outward relative to each other before bridging
      const fIdA = loopA.faceIds.values().next().value;
      const fIdB = loopB.faceIds.values().next().value;
      let vertsA = loopA.vertexIds;
      let vertsB = loopB.vertexIds;

      if (fIdA !== undefined) {
        const fA = mesh.faces.get(fIdA);
        if (fA) {
          const dotA = fA.normal.x * dirAB.x + fA.normal.y * dirAB.y + fA.normal.z * dirAB.z;
          if (dotA > 0) {
            // Normal points inward toward B -> flip A so it faces outward away from B
            const smoothA = fA.smooth;
            const origVerts = mesh.getFaceVertexIds(fIdA);
            mesh.removeFace(fIdA);
            const flipped = origVerts.slice().reverse();
            mesh.addFace(flipped, smoothA);
            vertsA = flipped;
          }
        }
      }

      if (fIdB !== undefined) {
        const fB = mesh.faces.get(fIdB);
        if (fB) {
          const dotB = fB.normal.x * dirAB.x + fB.normal.y * dirAB.y + fB.normal.z * dirAB.z;
          if (dotB < 0) {
            // Normal points inward toward A -> flip B so it faces outward away from A
            const smoothB = fB.smooth;
            const origVerts = mesh.getFaceVertexIds(fIdB);
            mesh.removeFace(fIdB);
            const flipped = origVerts.slice().reverse();
            mesh.addFace(flipped, smoothB);
            vertsB = flipped;
          }
        }
      }

      const bridged = bridgeLoopPair(mesh, vertsA, vertsB);
      createdFaceIds.push(...bridged);
    }

    mesh.cleanupUnusedTopology(true);
    loops = collectBoundaryLoops(mesh);
    compByFace = computeFaceComponents(mesh);
  }

  // Step 3: Cap all remaining open boundary loops (holes in 3D shells)
  for (const loop of loops) {
    const capVerts = loop.vertexIds.slice().reverse();
    if (!canAddFaceCleanly(mesh, capVerts)) continue;

    // Avoid creating a degenerate 0-volume back-to-back face on a lone 1-face planar quad
    if (loop.faceIds.size === 1) {
      const onlyFaceId = loop.faceIds.values().next().value!;
      const onlyFace = mesh.faces.get(onlyFaceId);
      const compId = compByFace.get(onlyFaceId);
      let compSize = 0;
      for (const c of compByFace.values()) {
        if (c === compId) compSize++;
      }
      if (onlyFace && compSize === 1 && onlyFace.degree === capVerts.length) {
        continue;
      }
    }

    const nf = mesh.addFace(capVerts, false);
    createdFaceIds.push(nf.id);
  }

  if (createdFaceIds.length === 0 && !weldedAny) {
    return emptyResult(
      'Нет подходящих дыр или разрозненных открытых поверхностей для закрытия.',
    );
  }

  mesh.cleanupUnusedTopology(true);
  return {
    applied: true,
    nextSelectionMode: createdFaceIds.length > 0 ? 'face' : undefined,
    selectedVertexIds: [],
    selectedEdgeIds: [],
    selectedFaceIds: createdFaceIds,
  };
}

