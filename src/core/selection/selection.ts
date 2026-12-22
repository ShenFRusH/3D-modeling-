import type { EntityId } from '../id';
import { mat4TransformPoint, type Mat4 } from '../math/mat4';
import { vec3, type Vec3 } from '../math/vec3';
import type { HalfEdgeMesh } from '../mesh/halfEdge';

/**
 * Selection state across Object, Vertex, Edge, and Face editing modes.
 * All element references use stable EntityIds so undo/redo and future
 * rigging bindings stay intact across edits.
 */

export type SelectionMode = 'object' | 'vertex' | 'edge' | 'face';

export interface SelectionState {
  mode: SelectionMode;
  selectedObjectId: EntityId | null;
  selectedVertexIds: Set<EntityId>;
  selectedEdgeIds: Set<EntityId>;
  selectedFaceIds: Set<EntityId>;
}

export function createSelectionState(initialObjectId: EntityId | null = null): SelectionState {
  return {
    mode: 'object',
    selectedObjectId: initialObjectId,
    selectedVertexIds: new Set<EntityId>(),
    selectedEdgeIds: new Set<EntityId>(),
    selectedFaceIds: new Set<EntityId>(),
  };
}

export function clearSubElementSelection(state: SelectionState): void {
  state.selectedVertexIds.clear();
  state.selectedEdgeIds.clear();
  state.selectedFaceIds.clear();
}

export function cloneSelectionState(state: SelectionState): SelectionState {
  return {
    mode: state.mode,
    selectedObjectId: state.selectedObjectId,
    selectedVertexIds: new Set(state.selectedVertexIds),
    selectedEdgeIds: new Set(state.selectedEdgeIds),
    selectedFaceIds: new Set(state.selectedFaceIds),
  };
}

/**
 * Resolves all unique mesh vertex IDs affected by the current sub-element selection.
 */
export function getSelectedMeshVertexIds(
  mesh: HalfEdgeMesh,
  selection: SelectionState,
): EntityId[] {
  const unique = new Set<EntityId>();

  if (selection.mode === 'vertex') {
    for (const vid of selection.selectedVertexIds) {
      if (mesh.vertices.has(vid)) unique.add(vid);
    }
  } else if (selection.mode === 'edge') {
    for (const eid of selection.selectedEdgeIds) {
      const edge = mesh.edges.get(eid);
      if (!edge) continue;
      const he = mesh.halfEdges.get(edge.halfEdgeId);
      if (!he) continue;
      unique.add(he.originVertexId);
      unique.add(he.targetVertexId);
    }
  } else if (selection.mode === 'face') {
    for (const fid of selection.selectedFaceIds) {
      const vids = mesh.getFaceVertexIds(fid);
      for (let i = 0; i < vids.length; i++) {
        unique.add(vids[i]);
      }
    }
  }

  return Array.from(unique);
}

/**
 * Computes the local-space centroid of the selected sub-elements, or (0,0,0) in object mode.
 */
export function computeSelectionLocalPivot(
  mesh: HalfEdgeMesh | null,
  selection: SelectionState,
  allowObjectFallback = false,
): Vec3 | null {
  if (selection.selectedObjectId === null) return null;
  if (selection.mode === 'object' || !mesh) {
    return vec3(0, 0, 0);
  }

  const vids = getSelectedMeshVertexIds(mesh, selection);
  if (vids.length === 0) {
    return allowObjectFallback ? vec3(0, 0, 0) : null;
  }

  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;

  for (let i = 0; i < vids.length; i++) {
    const v = mesh.vertices.get(vids[i]);
    if (!v) continue;
    sx += v.x;
    sy += v.y;
    sz += v.z;
    count++;
  }

  if (count === 0) {
    return allowObjectFallback ? vec3(0, 0, 0) : null;
  }
  return vec3(sx / count, sy / count, sz / count);
}

/**
 * Computes the world-space pivot where the transform gizmo should be placed.
 */
export function computeSelectionWorldPivot(
  mesh: HalfEdgeMesh | null,
  worldMatrix: Mat4,
  selection: SelectionState,
  allowObjectFallback = false,
): Vec3 | null {
  const localPivot = computeSelectionLocalPivot(mesh, selection, allowObjectFallback);
  if (!localPivot) return null;
  const out = vec3();
  return mat4TransformPoint(out, worldMatrix, localPivot);
}
