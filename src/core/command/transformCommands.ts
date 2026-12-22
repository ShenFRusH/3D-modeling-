import type { EntityId } from '../id';
import type { Vec3 } from '../math/vec3';
import type { SceneGraph } from '../scene/sceneGraph';
import type { SceneCommand } from './command';

/**
 * Reversible commands for object-level transforms (position, rotation, scale)
 * and sub-element vertex deformation (moving/rotating/scaling vertices, edges, faces).
 */

export interface TransformSnapshot {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export class TransformObjectCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly before: TransformSnapshot;
  private readonly after: TransformSnapshot;

  constructor(
    scene: SceneGraph,
    objectId: EntityId,
    before: TransformSnapshot,
    after: TransformSnapshot,
    actionLabel = 'Трансформация',
  ) {
    this.scene = scene;
    this.objectId = objectId;
    this.before = {
      position: { ...before.position },
      rotation: { ...before.rotation },
      scale: { ...before.scale },
    };
    this.after = {
      position: { ...after.position },
      rotation: { ...after.rotation },
      scale: { ...after.scale },
    };
    const obj = scene.getObject(objectId);
    this.label = obj ? `${actionLabel}: ${obj.name}` : actionLabel;
  }

  public execute(): void {
    this.applySnapshot(this.after);
  }

  public undo(): void {
    this.applySnapshot(this.before);
  }

  private applySnapshot(snap: TransformSnapshot): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    obj.transform.setPosition(snap.position.x, snap.position.y, snap.position.z);
    obj.transform.setRotation(snap.rotation.x, snap.rotation.y, snap.rotation.z);
    obj.transform.setScale(snap.scale.x, snap.scale.y, snap.scale.z);
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }
}

export class TransformVerticesCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly beforePositions: Map<EntityId, Vec3>;
  private readonly afterPositions: Map<EntityId, Vec3>;
  private readonly beforeModified: boolean;

  constructor(
    scene: SceneGraph,
    objectId: EntityId,
    beforePositions: Map<EntityId, Vec3>,
    afterPositions: Map<EntityId, Vec3>,
    actionLabel = 'Изменить вершины',
  ) {
    this.scene = scene;
    this.objectId = objectId;
    this.beforePositions = new Map();
    for (const [id, p] of beforePositions) {
      this.beforePositions.set(id, { ...p });
    }
    this.afterPositions = new Map();
    for (const [id, p] of afterPositions) {
      this.afterPositions.set(id, { ...p });
    }
    const obj = scene.getObject(objectId);
    this.beforeModified = obj?.geometryModified ?? false;
    this.label = obj ? `${actionLabel}: ${obj.name}` : actionLabel;
  }

  public execute(): void {
    this.applyPositions(this.afterPositions, true);
  }

  public undo(): void {
    this.applyPositions(this.beforePositions, this.beforeModified);
  }

  private applyPositions(positions: Map<EntityId, Vec3>, modified: boolean): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj || !obj.mesh) return;
    obj.mesh.applyVertexPositions(positions);
    obj.geometryModified = modified;
    obj.updateWorldMatrices(true);
    this.scene.markModified();
  }
}
