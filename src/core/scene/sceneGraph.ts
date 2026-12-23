import { globalObjectIdGenerator, type EntityId } from '../id';
import type { Skeleton } from '../animation/skeleton';
import type { SkinBinding } from '../animation/skinning';
import type { AnimationClip } from '../animation/timeline';
import { HalfEdgeMesh } from '../mesh/halfEdge';
import {
  PRIMITIVE_CATALOG,
  clonePrimitiveParams,
  createPrimitiveMesh,
  getLegacyDefaultParams,
  type PrimitiveParams,
  type PrimitiveType,
} from '../mesh/primitives';
import {
  cloneMaterial,
  createDefaultMaterial,
  type TexturePreset,
} from './material';
import { SceneObject, type SceneObjectKind } from './sceneObject';

/**
 * Root SceneGraph managing the object & group hierarchy, stable ID lookup,
 * future animation attachment slots, and aggregate geometry/material summaries.
 */

export interface SceneObjectDimensions {
  width: number;
  height: number;
  depth: number;
}

export interface SceneObjectSummary {
  id: EntityId;
  name: string;
  primitiveType: SceneObjectKind;
  isGroup: boolean;
  childCount: number;
  visible: boolean;
  effectivelyVisible: boolean;
  vertexCount: number;
  edgeCount: number;
  faceCount: number;
  triangleCount: number;
  parentId: EntityId | null;
  parentName: string | null;
  depth: number;
  dimensions: SceneObjectDimensions;
  baseColor: [number, number, number];
  roughness: number;
  metallic: number;
  texturePreset: TexturePreset;
  textureScale: number;
  primitiveParams: PrimitiveParams | null;
  geometryModified: boolean;
}

export interface SceneTotals {
  objectCount: number;
  vertexCount: number;
  faceCount: number;
  triangleCount: number;
}

export interface CreatePrimitiveOptions {
  name?: string;
  params?: PrimitiveParams;
  baseColor?: [number, number, number];
  roughness?: number;
  metallic?: number;
  texturePreset?: TexturePreset;
  textureScale?: number;
}

export class SceneGraph {
  public readonly root: SceneObject;
  private readonly objectsById = new Map<EntityId, SceneObject>();
  private readonly primitiveCounters = new Map<PrimitiveType, number>();
  private groupCounter = 0;
  private version = 1;

  // Reserved animation subsystem containers (interfaces only)
  public readonly skeletons = new Map<EntityId, Skeleton>();
  public readonly skinBindings = new Map<EntityId, SkinBinding>();
  public readonly animationClips = new Map<EntityId, AnimationClip>();

  constructor() {
    this.root = new SceneObject(0, 'Сцена', null, 'custom');
  }

  public get sceneVersion(): number {
    return this.version;
  }

  public markModified(): void {
    this.version++;
  }

  public peekNextPrimitiveName(type: PrimitiveType): string {
    const meta = PRIMITIVE_CATALOG.find((p) => p.type === type);
    const base = meta ? meta.labelRu : 'Объект';
    const nextCount = (this.primitiveCounters.get(type) ?? 0) + 1;
    return nextCount === 1 ? base : `${base} ${nextCount}`;
  }

  public nextPrimitiveName(type: PrimitiveType): string {
    const meta = PRIMITIVE_CATALOG.find((p) => p.type === type);
    const base = meta ? meta.labelRu : 'Объект';
    const count = (this.primitiveCounters.get(type) ?? 0) + 1;
    this.primitiveCounters.set(type, count);
    return count === 1 ? base : `${base} ${count}`;
  }

  public peekNextGroupName(): string {
    const next = this.groupCounter + 1;
    return next === 1 ? 'Группа' : `Группа ${next}`;
  }

  public nextGroupName(): string {
    this.groupCounter++;
    return this.groupCounter === 1 ? 'Группа' : `Группа ${this.groupCounter}`;
  }

  public createPrimitiveObject(
    type: PrimitiveType,
    position?: [number, number, number],
    options?: CreatePrimitiveOptions,
  ): SceneObject {
    const id = globalObjectIdGenerator.next();
    const meta = PRIMITIVE_CATALOG.find((p) => p.type === type)!;
    const params = options?.params
      ? clonePrimitiveParams(options.params)!
      : getLegacyDefaultParams(type);
    const mesh = options?.params
      ? createPrimitiveMesh(type, params)
      : createPrimitiveMesh(type);
    const color = options?.baseColor ? [...options.baseColor] as [number, number, number] : [...meta.defaultColor] as [number, number, number];
    const material = createDefaultMaterial(id, `Материал ${meta.labelRu}`, color, {
      roughness: options?.roughness,
      metallic: options?.metallic,
      texturePreset: options?.texturePreset,
      textureScale: options?.textureScale,
    });
    const customName = options?.name?.trim();
    const name = customName && customName.length > 0 ? customName : this.nextPrimitiveName(type);
    if (customName && customName.length > 0) {
      this.primitiveCounters.set(type, (this.primitiveCounters.get(type) ?? 0) + 1);
    }
    const obj = new SceneObject(id, name, mesh, type, material, params);

    if (position) {
      obj.transform.setPosition(position[0], position[1], position[2]);
    }
    return obj;
  }

  public createGroupObject(
    name?: string,
    position?: [number, number, number],
  ): SceneObject {
    const id = globalObjectIdGenerator.next();
    const trimmed = name?.trim();
    const finalName = trimmed && trimmed.length > 0 ? trimmed : this.nextGroupName();
    if (trimmed && trimmed.length > 0) {
      this.groupCounter++;
    }
    const group = new SceneObject(id, finalName, null, 'group');
    if (position) {
      group.transform.setPosition(position[0], position[1], position[2]);
    }
    return group;
  }

  public createCustomObject(name: string, mesh: HalfEdgeMesh): SceneObject {
    const id = globalObjectIdGenerator.next();
    return new SceneObject(id, name, mesh, 'custom');
  }

  public addObject(obj: SceneObject, parentId: EntityId | null = null): void {
    const parent =
      parentId !== null ? this.objectsById.get(parentId) ?? this.root : this.root;
    parent.addChild(obj);
    this.registerSubtree(obj);
    obj.updateWorldMatrices(true);
    this.version++;
  }

  public clear(): void {
    this.root.children.length = 0;
    this.objectsById.clear();
    this.primitiveCounters.clear();
    this.groupCounter = 0;
    this.skeletons.clear();
    this.skinBindings.clear();
    this.animationClips.clear();
    this.version++;
  }

  public duplicateObject(sourceId: EntityId): SceneObject | null {
    const source = this.objectsById.get(sourceId);
    if (!source) return null;

    const cloneNode = (node: SceneObject, isRoot: boolean): SceneObject => {
      const id = globalObjectIdGenerator.next();
      let clonedMesh: HalfEdgeMesh | null = null;
      if (node.mesh) {
        clonedMesh = new HalfEdgeMesh();
        clonedMesh.restoreSnapshot(node.mesh.captureSnapshot());
      }
      const mat = cloneMaterial(node.material);
      const clonedMat = { ...mat, id };
      const clonedName = isRoot ? `${node.name} (копия)` : node.name;
      const copy = new SceneObject(
        id,
        clonedName,
        clonedMesh,
        node.primitiveType,
        clonedMat,
        clonePrimitiveParams(node.primitiveParams),
      );
      copy.geometryModified = node.geometryModified;
      copy.visible = node.visible;
      copy.transform.setPosition(
        node.transform.position.x + (isRoot ? 1.2 : 0),
        node.transform.position.y,
        node.transform.position.z + (isRoot ? 0.6 : 0),
      );
      copy.transform.setRotation(
        node.transform.rotation.x,
        node.transform.rotation.y,
        node.transform.rotation.z,
      );
      copy.transform.setScale(
        node.transform.scale.x,
        node.transform.scale.y,
        node.transform.scale.z,
      );
      for (const child of node.children) {
        copy.addChild(cloneNode(child, false));
      }
      return copy;
    };

    return cloneNode(source, true);
  }

  public removeObject(objectId: EntityId): SceneObject | null {
    const obj = this.objectsById.get(objectId);
    if (!obj || !obj.parent) return null;
    obj.parent.removeChild(objectId);
    this.unregisterSubtree(obj);
    this.version++;
    return obj;
  }

  public getObject(objectId: EntityId): SceneObject | undefined {
    return this.objectsById.get(objectId);
  }

  public getAllObjects(): SceneObject[] {
    const result: SceneObject[] = [];
    this.collectObjects(this.root, result);
    return result;
  }

  public getObjectSummaries(): SceneObjectSummary[] {
    const summaries: SceneObjectSummary[] = [];
    this.collectSummaries(this.root, 0, summaries);
    return summaries;
  }

  public getTotals(): SceneTotals {
    let objectCount = 0;
    let vertexCount = 0;
    let faceCount = 0;
    let triangleCount = 0;

    for (const obj of this.objectsById.values()) {
      objectCount++;
      if (obj.mesh) {
        const rd = obj.getRenderData();
        vertexCount += obj.mesh.vertexCount;
        faceCount += obj.mesh.faceCount;
        triangleCount += rd ? rd.triangleCount : 0;
      }
    }

    return { objectCount, vertexCount, faceCount, triangleCount };
  }

  public updateWorldMatrices(): void {
    this.root.updateWorldMatrices(false);
  }

  /**
   * Computes a neat spawn position arranged on a gentle spiral grid so newly added
   * primitives are immediately visible without overlapping the origin cube.
   */
  public computeNextSpawnPosition(): [number, number, number] {
    const meshCount = Array.from(this.objectsById.values()).filter((o) => !o.isGroup).length;
    if (meshCount === 0) return [0, 0, 0];

    const ringRadius = 2.9;
    const angle = ((meshCount - 1) * Math.PI * 2) / 6;
    const layer = Math.floor((meshCount - 1) / 6) + 1;
    const dist = ringRadius * layer;
    return [
      Math.round(Math.cos(angle) * dist * 100) / 100,
      0,
      Math.round(Math.sin(angle) * dist * 100) / 100,
    ];
  }

  private registerSubtree(node: SceneObject): void {
    this.objectsById.set(node.id, node);
    for (let i = 0; i < node.children.length; i++) {
      this.registerSubtree(node.children[i]);
    }
  }

  private unregisterSubtree(node: SceneObject): void {
    this.objectsById.delete(node.id);
    for (let i = 0; i < node.children.length; i++) {
      this.unregisterSubtree(node.children[i]);
    }
  }

  private collectObjects(node: SceneObject, out: SceneObject[]): void {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      out.push(child);
      this.collectObjects(child, out);
    }
  }

  private computeNodeDimensions(obj: SceneObject): SceneObjectDimensions {
    if (obj.mesh) {
      const b = obj.mesh.localBounds;
      return {
        width: Math.abs((b.maxX - b.minX) * obj.transform.scale.x),
        height: Math.abs((b.maxY - b.minY) * obj.transform.scale.y),
        depth: Math.abs((b.maxZ - b.minZ) * obj.transform.scale.z),
      };
    }
    if (obj.children.length === 0) {
      return { width: 0, height: 0, depth: 0 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    const stack = [...obj.children];
    while (stack.length > 0) {
      const c = stack.pop()!;
      if (c.mesh) {
        minX = Math.min(minX, c.worldBounds.minX);
        minY = Math.min(minY, c.worldBounds.minY);
        minZ = Math.min(minZ, c.worldBounds.minZ);
        maxX = Math.max(maxX, c.worldBounds.maxX);
        maxY = Math.max(maxY, c.worldBounds.maxY);
        maxZ = Math.max(maxZ, c.worldBounds.maxZ);
      }
      for (const gc of c.children) stack.push(gc);
    }
    if (!Number.isFinite(minX)) {
      return { width: 0, height: 0, depth: 0 };
    }
    return {
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
      depth: Math.max(0, maxZ - minZ),
    };
  }

  private collectSummaries(node: SceneObject, depth: number, out: SceneObjectSummary[]): void {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      const rd = child.mesh ? child.getRenderData() : null;
      const parentId = child.parent && child.parent.id !== 0 ? child.parent.id : null;
      out.push({
        id: child.id,
        name: child.name,
        primitiveType: child.primitiveType,
        isGroup: child.isGroup,
        childCount: child.children.length,
        visible: child.visible,
        effectivelyVisible: child.isEffectivelyVisible(),
        vertexCount: child.mesh ? child.mesh.vertexCount : 0,
        edgeCount: child.mesh ? child.mesh.edgeCount : 0,
        faceCount: child.mesh ? child.mesh.faceCount : 0,
        triangleCount: rd ? rd.triangleCount : 0,
        parentId,
        parentName: parentId !== null && child.parent ? child.parent.name : null,
        depth,
        dimensions: this.computeNodeDimensions(child),
        baseColor: [child.material.baseColor[0], child.material.baseColor[1], child.material.baseColor[2]],
        roughness: child.material.roughness,
        metallic: child.material.metallic,
        texturePreset: child.material.texturePreset,
        textureScale: child.material.textureScale,
        primitiveParams: clonePrimitiveParams(child.primitiveParams),
        geometryModified: child.geometryModified,
      });
      this.collectSummaries(child, depth + 1, out);
    }
  }
}
