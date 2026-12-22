import type { EntityId } from '../id';
import type { MeshSnapshot } from '../mesh/halfEdge';
import type { SceneGraph } from '../scene/sceneGraph';
import type { SelectionMode, SelectionState } from '../selection/selection';
import type { SceneCommand } from './command';

/**
 * Undoable/Redoable command for Stage 3 polygonal topology operations
 * (Extrude, Inset, Bevel, Loop Cut, Merge, Close, Delete).
 *
 * Captures exact HalfEdgeMesh snapshots (preserving all untouched EntityIds)
 * and restores mesh topology, modified flag, and selection state on undo/redo.
 */

export interface SelectionSnapshot {
  mode: SelectionMode;
  selectedObjectId: EntityId | null;
  selectedVertexIds: EntityId[];
  selectedEdgeIds: EntityId[];
  selectedFaceIds: EntityId[];
}

export function snapshotSelection(sel: SelectionState): SelectionSnapshot {
  return {
    mode: sel.mode,
    selectedObjectId: sel.selectedObjectId,
    selectedVertexIds: Array.from(sel.selectedVertexIds),
    selectedEdgeIds: Array.from(sel.selectedEdgeIds),
    selectedFaceIds: Array.from(sel.selectedFaceIds),
  };
}

export class ModifyMeshCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly beforeMesh: MeshSnapshot;
  private afterMesh: MeshSnapshot;
  private readonly beforeModified: boolean;
  private readonly beforeSelection: SelectionSnapshot;
  private afterSelection: SelectionSnapshot;
  private readonly onRestoreSelection: (snap: SelectionSnapshot) => void;

  constructor(
    scene: SceneGraph,
    objectId: EntityId,
    beforeMesh: MeshSnapshot,
    afterMesh: MeshSnapshot,
    beforeSelection: SelectionSnapshot,
    afterSelection: SelectionSnapshot,
    actionLabel: string,
    onRestoreSelection: (snap: SelectionSnapshot) => void,
  ) {
    this.scene = scene;
    this.objectId = objectId;
    this.beforeMesh = beforeMesh;
    this.afterMesh = afterMesh;
    this.beforeSelection = beforeSelection;
    this.afterSelection = afterSelection;
    this.onRestoreSelection = onRestoreSelection;
    const obj = scene.getObject(objectId);
    this.beforeModified = obj?.geometryModified ?? false;
    this.label = obj ? `${actionLabel}: ${obj.name}` : actionLabel;
  }

  public updateAfterState(afterMesh: MeshSnapshot, afterSelection: SelectionSnapshot): void {
    this.afterMesh = afterMesh;
    this.afterSelection = afterSelection;
    this.execute();
  }

  public execute(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj || !obj.mesh) return;
    obj.mesh.restoreSnapshot(this.afterMesh);
    obj.geometryModified = true;
    obj.updateWorldMatrices(true);
    this.scene.markModified();
    this.onRestoreSelection(this.afterSelection);
  }

  public undo(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj || !obj.mesh) return;
    obj.mesh.restoreSnapshot(this.beforeMesh);
    obj.geometryModified = this.beforeModified;
    obj.updateWorldMatrices(true);
    this.scene.markModified();
    this.onRestoreSelection(this.beforeSelection);
  }
}
