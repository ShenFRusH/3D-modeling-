import type { EntityId } from '../id';
import {
  mat4Create,
  mat4Invert,
  mat4Multiply,
  mat4TransformPoint,
} from '../math/mat4';
import { vec3, type Vec3 } from '../math/vec3';
import type { MeshSnapshot } from '../mesh/halfEdge';
import {
  clonePrimitiveParams,
  createPrimitiveMesh,
  type PrimitiveParams,
} from '../mesh/primitives';
import { cloneMaterial, type Material } from '../scene/material';
import type { SceneGraph } from '../scene/sceneGraph';
import type { SceneObject } from '../scene/sceneObject';
import {
  mirrorObjectTreeInPlace,
  type MirrorAxis,
} from '../tools/copyOperations';
import type { SceneCommand } from './command';

/**
 * Concrete scene-level commands (add, delete, toggle visibility, rename,
 * material edit, primitive param rebuild, create group, ungroup).
 * Every mutation goes through CommandHistory for consistent undo/redo.
 */

export class AddObjectCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly object: SceneObject;
  private readonly parentId: EntityId | null;

  constructor(scene: SceneGraph, object: SceneObject, parentId: EntityId | null = null) {
    this.scene = scene;
    this.object = object;
    this.parentId = parentId;
    this.label = `Добавить: ${object.name}`;
  }

  public execute(): void {
    this.scene.addObject(this.object, this.parentId);
  }

  public undo(): void {
    this.scene.removeObject(this.object.id);
  }
}

export class DeleteObjectCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private removedObject: SceneObject | null = null;
  private parentId: EntityId | null = null;

  constructor(scene: SceneGraph, objectId: EntityId) {
    this.scene = scene;
    this.objectId = objectId;
    const obj = scene.getObject(objectId);
    this.label = obj ? `Удалить: ${obj.name}` : 'Удалить объект';
  }

  public execute(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    this.parentId = obj.parent && obj.parent.id !== 0 ? obj.parent.id : null;
    this.removedObject = this.scene.removeObject(this.objectId);
  }

  public undo(): void {
    if (!this.removedObject) return;
    this.scene.addObject(this.removedObject, this.parentId);
  }
}

export class ToggleVisibilityCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly nextVisible: boolean;
  private prevVisible = true;

  constructor(scene: SceneGraph, objectId: EntityId, nextVisible: boolean) {
    this.scene = scene;
    this.objectId = objectId;
    this.nextVisible = nextVisible;
    const obj = scene.getObject(objectId);
    this.label = `${nextVisible ? 'Показать' : 'Скрыть'}: ${obj?.name ?? 'объект'}`;
  }

  public execute(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    this.prevVisible = obj.visible;
    obj.visible = this.nextVisible;
    this.scene.markModified();
  }

  public undo(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    obj.visible = this.prevVisible;
    this.scene.markModified();
  }
}

export class RenameObjectCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly beforeName: string;
  private readonly afterName: string;

  constructor(scene: SceneGraph, objectId: EntityId, nextName: string) {
    this.scene = scene;
    this.objectId = objectId;
    const obj = scene.getObject(objectId);
    this.beforeName = obj?.name ?? 'Объект';
    this.afterName = nextName.trim() || this.beforeName;
    this.label = `Переименовать: ${this.afterName}`;
  }

  public execute(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    obj.name = this.afterName;
    this.scene.markModified();
  }

  public undo(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    obj.name = this.beforeName;
    this.scene.markModified();
  }
}

export class UpdateObjectMaterialCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly beforeMaterial: Material;
  private readonly afterMaterial: Material;

  constructor(
    scene: SceneGraph,
    objectId: EntityId,
    nextMaterial: Material,
    actionLabel = 'Материал',
  ) {
    this.scene = scene;
    this.objectId = objectId;
    const obj = scene.getObject(objectId);
    this.beforeMaterial = obj ? cloneMaterial(obj.material) : cloneMaterial(nextMaterial);
    this.afterMaterial = cloneMaterial(nextMaterial);
    this.label = obj ? `${actionLabel}: ${obj.name}` : actionLabel;
  }

  public execute(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    obj.material = cloneMaterial(this.afterMaterial);
    this.scene.markModified();
  }

  public undo(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    obj.material = cloneMaterial(this.beforeMaterial);
    this.scene.markModified();
  }
}

export class UpdateObjectParamsCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly beforeParams: PrimitiveParams | null;
  private readonly afterParams: PrimitiveParams;
  private readonly beforeModified: boolean;
  private beforeSnapshot: MeshSnapshot | null = null;
  private afterSnapshot: MeshSnapshot | null = null;

  constructor(scene: SceneGraph, objectId: EntityId, nextParams: PrimitiveParams) {
    this.scene = scene;
    this.objectId = objectId;
    const obj = scene.getObject(objectId);
    this.beforeParams = clonePrimitiveParams(obj?.primitiveParams ?? null);
    this.afterParams = clonePrimitiveParams(nextParams)!;
    this.beforeModified = obj?.geometryModified ?? false;
    if (obj?.mesh) {
      this.beforeSnapshot = obj.mesh.captureSnapshot();
    }
    this.label = obj ? `Параметры: ${obj.name}` : 'Параметры объекта';
  }

  public execute(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj || obj.isGroup || obj.primitiveType === 'custom' || obj.primitiveType === 'group') {
      return;
    }
    if (this.afterSnapshot && obj.mesh) {
      obj.mesh.restoreSnapshot(this.afterSnapshot);
      obj.primitiveParams = clonePrimitiveParams(this.afterParams);
      obj.geometryModified = false;
      obj.updateWorldMatrices(true);
    } else {
      const nextMesh = createPrimitiveMesh(obj.primitiveType, this.afterParams);
      this.afterSnapshot = nextMesh.captureSnapshot();
      obj.replaceMesh(nextMesh, this.afterParams);
    }
    this.scene.markModified();
  }

  public undo(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    if (this.beforeSnapshot && obj.mesh) {
      obj.mesh.restoreSnapshot(this.beforeSnapshot);
      obj.primitiveParams = clonePrimitiveParams(this.beforeParams);
      obj.geometryModified = this.beforeModified;
      obj.updateWorldMatrices(true);
    }
    this.scene.markModified();
  }
}

interface ReparentRecord {
  objectId: EntityId;
  prevParentId: EntityId | null;
  prevPosition: Vec3;
  newLocalPosition: Vec3;
}

export class CreateGroupCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly group: SceneObject;
  private readonly records: ReparentRecord[] = [];
  private prepared = false;

  constructor(scene: SceneGraph, groupName: string, memberIds: EntityId[]) {
    this.scene = scene;
    this.scene.updateWorldMatrices();

    // Filter valid top-most selected objects (avoid nesting a child AND its already-selected parent awkwardly)
    const idSet = new Set(memberIds);
    const members: SceneObject[] = [];
    for (const id of idSet) {
      const obj = scene.getObject(id);
      if (!obj) continue;
      let ancestorSelected = false;
      let p = obj.parent;
      while (p && p.id !== 0) {
        if (idSet.has(p.id)) {
          ancestorSelected = true;
          break;
        }
        p = p.parent;
      }
      if (!ancestorSelected) {
        members.push(obj);
      }
    }

    // Place group pivot at centroid of member world positions so gizmo is centered cleanly
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const m of members) {
      cx += m.transform.worldMatrix[12];
      cy += m.transform.worldMatrix[13];
      cz += m.transform.worldMatrix[14];
    }
    if (members.length > 0) {
      cx /= members.length;
      cy /= members.length;
      cz /= members.length;
    }

    this.group = scene.createGroupObject(groupName, [cx, cy, cz]);
    this.label = `Группа: ${this.group.name}`;

    for (const m of members) {
      const worldPos = vec3(
        m.transform.worldMatrix[12],
        m.transform.worldMatrix[13],
        m.transform.worldMatrix[14],
      );
      this.records.push({
        objectId: m.id,
        prevParentId: m.parent && m.parent.id !== 0 ? m.parent.id : null,
        prevPosition: { ...m.transform.position },
        newLocalPosition: vec3(worldPos.x - cx, worldPos.y - cy, worldPos.z - cz),
      });
    }
  }

  public get groupId(): EntityId {
    return this.group.id;
  }

  public execute(): void {
    this.scene.updateWorldMatrices();
    this.scene.addObject(this.group, null);
    for (const rec of this.records) {
      const child = this.scene.getObject(rec.objectId);
      if (!child) continue;
      if (!this.prepared && child.parent && child.parent.id !== 0) {
        // Compute world rotation preservation if child had a rotated parent?
        // For clean group creation we keep position exact in world space.
      }
      const removed = this.scene.removeObject(rec.objectId);
      if (removed) {
        removed.transform.setPosition(
          rec.newLocalPosition.x,
          rec.newLocalPosition.y,
          rec.newLocalPosition.z,
        );
        this.scene.addObject(removed, this.group.id);
      }
    }
    this.prepared = true;
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }

  public undo(): void {
    for (const rec of this.records) {
      const child = this.scene.removeObject(rec.objectId);
      if (!child) continue;
      child.transform.setPosition(rec.prevPosition.x, rec.prevPosition.y, rec.prevPosition.z);
      this.scene.addObject(child, rec.prevParentId);
    }
    this.scene.removeObject(this.group.id);
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }
}

interface UngroupChildRecord {
  objectId: EntityId;
  prevLocalPos: Vec3;
  worldPos: Vec3;
}

export class UngroupCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly groupId: EntityId;
  private groupNode: SceneObject | null = null;
  private parentId: EntityId | null = null;
  private records: UngroupChildRecord[] = [];
  private captured = false;

  constructor(scene: SceneGraph, groupId: EntityId) {
    this.scene = scene;
    this.groupId = groupId;
    const grp = scene.getObject(groupId);
    this.label = grp ? `Разгруппировать: ${grp.name}` : 'Разгруппировать';
  }

  public execute(): void {
    this.scene.updateWorldMatrices();
    const grp = this.scene.getObject(this.groupId);
    if (!grp || !grp.isGroup) return;

    if (!this.captured) {
      this.groupNode = grp;
      this.parentId = grp.parent && grp.parent.id !== 0 ? grp.parent.id : null;
      this.records = grp.children.map((c) => ({
        objectId: c.id,
        prevLocalPos: { ...c.transform.position },
        worldPos: vec3(
          c.transform.worldMatrix[12],
          c.transform.worldMatrix[13],
          c.transform.worldMatrix[14],
        ),
      }));
      this.captured = true;
    }

    const targetParent = this.parentId ? this.scene.getObject(this.parentId) ?? null : null;
    const invParent = mat4Create();
    const hasInvParent =
      targetParent !== null && mat4Invert(invParent, targetParent.transform.worldMatrix);

    for (const rec of this.records) {
      const child = this.scene.removeObject(rec.objectId);
      if (!child) continue;
      if (hasInvParent) {
        const localPos = mat4TransformPoint(vec3(), invParent, rec.worldPos);
        child.transform.setPosition(localPos.x, localPos.y, localPos.z);
      } else {
        child.transform.setPosition(rec.worldPos.x, rec.worldPos.y, rec.worldPos.z);
      }
      this.scene.addObject(child, this.parentId);
    }

    this.scene.removeObject(this.groupId);
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }

  public undo(): void {
    if (!this.groupNode) return;
    this.scene.addObject(this.groupNode, this.parentId);
    for (const rec of this.records) {
      const child = this.scene.removeObject(rec.objectId);
      if (!child) continue;
      child.transform.setPosition(rec.prevLocalPos.x, rec.prevLocalPos.y, rec.prevLocalPos.z);
      this.scene.addObject(child, this.groupId);
    }
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }
}

interface NodeMirrorSnapshot {
  objectId: EntityId;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  geometryModified: boolean;
  meshSnapshot: MeshSnapshot | null;
}

export class AddObjectsBatchCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objects: SceneObject[];
  private readonly parentId: EntityId | null;

  constructor(
    scene: SceneGraph,
    objects: SceneObject[],
    parentId: EntityId | null = null,
    label?: string,
  ) {
    this.scene = scene;
    this.objects = objects;
    this.parentId = parentId;
    this.label = label ?? `Добавить копии (${objects.length})`;
  }

  public execute(): void {
    for (const obj of this.objects) {
      this.scene.addObject(obj, this.parentId);
    }
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }

  public undo(): void {
    for (let i = this.objects.length - 1; i >= 0; i--) {
      this.scene.removeObject(this.objects[i].id);
    }
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }
}

export class MirrorObjectInPlaceCommand implements SceneCommand {
  public readonly label: string;
  private readonly scene: SceneGraph;
  private readonly objectId: EntityId;
  private readonly axis: MirrorAxis;
  private readonly planeCoord: number;
  private beforeSnapshots: NodeMirrorSnapshot[] | null = null;

  constructor(
    scene: SceneGraph,
    objectId: EntityId,
    axis: MirrorAxis,
    planeCoord: number,
  ) {
    this.scene = scene;
    this.objectId = objectId;
    this.axis = axis;
    this.planeCoord = planeCoord;
    const obj = scene.getObject(objectId);
    this.label = obj
      ? `Зеркало (${axis.toUpperCase()}): ${obj.name}`
      : `Зеркало (${axis.toUpperCase()})`;
  }

  private captureTree(node: SceneObject, out: NodeMirrorSnapshot[]): void {
    out.push({
      objectId: node.id,
      position: { ...node.transform.position },
      rotation: { ...node.transform.rotation },
      scale: { ...node.transform.scale },
      geometryModified: node.geometryModified,
      meshSnapshot: node.mesh ? node.mesh.captureSnapshot() : null,
    });
    for (const child of node.children) {
      this.captureTree(child, out);
    }
  }

  public execute(): void {
    const obj = this.scene.getObject(this.objectId);
    if (!obj) return;
    if (!this.beforeSnapshots) {
      const snaps: NodeMirrorSnapshot[] = [];
      this.captureTree(obj, snaps);
      this.beforeSnapshots = snaps;
    }
    mirrorObjectTreeInPlace(obj, this.axis, this.planeCoord, true);
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }

  public undo(): void {
    if (!this.beforeSnapshots) return;
    for (const snap of this.beforeSnapshots) {
      const node = this.scene.getObject(snap.objectId);
      if (!node) continue;
      node.transform.setPosition(snap.position.x, snap.position.y, snap.position.z);
      node.transform.setRotation(snap.rotation.x, snap.rotation.y, snap.rotation.z);
      node.transform.setScale(snap.scale.x, snap.scale.y, snap.scale.z);
      node.geometryModified = snap.geometryModified;
      if (snap.meshSnapshot && node.mesh) {
        node.mesh.restoreSnapshot(snap.meshSnapshot);
        node.updateWorldMatrices(true);
      }
    }
    this.scene.updateWorldMatrices();
    this.scene.markModified();
  }
}

void mat4Multiply;
