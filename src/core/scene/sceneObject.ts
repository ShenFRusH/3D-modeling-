import type { EntityId } from '../id';
import { aabbCreateEmpty, aabbTransform, type Aabb } from '../math/aabb';
import { mat4Copy, mat4Multiply } from '../math/mat4';
import type { HalfEdgeMesh } from '../mesh/halfEdge';
import {
  clonePrimitiveParams,
  type PrimitiveParams,
  type PrimitiveType,
} from '../mesh/primitives';
import {
  buildRenderMeshData,
  updateRenderMeshVertices,
  type RenderMeshData,
} from '../mesh/triangulate';
import { BvhTree } from '../spatial/bvh';
import { createDefaultMaterial, type Material } from './material';
import type { MeshModifier } from './modifier';
import { Transform } from './transform';

/**
 * SceneObject node representing an entry in the hierarchical scene tree
 * (mesh primitive, custom mesh, or object group).
 * Holds stable EntityId, transform, base HalfEdgeMesh, primitive params,
 * material, modifier stack, cached GPU-ready RenderMeshData, and local BVH tree.
 */

export type SceneObjectKind = PrimitiveType | 'custom' | 'group';

export class SceneObject {
  public readonly id: EntityId;
  public name: string;
  public readonly primitiveType: SceneObjectKind;
  public primitiveParams: PrimitiveParams | null = null;
  public geometryModified = false;
  public readonly transform = new Transform();
  public mesh: HalfEdgeMesh | null;
  public material: Material;
  public readonly modifiers: MeshModifier[] = [];
  public visible = true;

  public parent: SceneObject | null = null;
  public readonly children: SceneObject[] = [];

  public readonly worldBounds: Aabb = aabbCreateEmpty();

  private cachedRenderData: RenderMeshData | null = null;
  private cachedMeshVersion = -1;
  private cachedBvh: BvhTree | null = null;

  constructor(
    id: EntityId,
    name: string,
    mesh: HalfEdgeMesh | null,
    primitiveType: SceneObjectKind = 'custom',
    material?: Material,
    primitiveParams?: PrimitiveParams | null,
  ) {
    this.id = id;
    this.name = name;
    this.mesh = mesh;
    this.primitiveType = primitiveType;
    this.primitiveParams = clonePrimitiveParams(primitiveParams ?? null);
    this.material = material ?? createDefaultMaterial(id);
  }

  public get isGroup(): boolean {
    return this.primitiveType === 'group';
  }

  public isEffectivelyVisible(): boolean {
    let cur: SceneObject | null = this;
    while (cur !== null) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  }

  public hasAncestor(ancestorId: EntityId): boolean {
    let cur = this.parent;
    while (cur !== null) {
      if (cur.id === ancestorId) return true;
      cur = cur.parent;
    }
    return false;
  }

  public addChild(child: SceneObject): void {
    if (child.parent) {
      child.parent.removeChild(child.id);
    }
    child.parent = this;
    this.children.push(child);
  }

  public removeChild(childId: EntityId): SceneObject | null {
    const idx = this.children.findIndex((c) => c.id === childId);
    if (idx === -1) return null;
    const [removed] = this.children.splice(idx, 1);
    removed.parent = null;
    return removed;
  }

  /**
   * Replaces base mesh (e.g. when regenerating a primitive with updated dimensions)
   * and invalidates cached GPU buffers & BVH cleanly.
   */
  public replaceMesh(nextMesh: HalfEdgeMesh, nextParams?: PrimitiveParams | null): void {
    this.mesh = nextMesh;
    if (nextParams !== undefined) {
      this.primitiveParams = clonePrimitiveParams(nextParams);
    }
    this.geometryModified = false;
    this.cachedRenderData = null;
    this.cachedMeshVersion = -1;
    this.cachedBvh = null;
    this.updateWorldMatrices(true);
  }

  /**
   * Returns evaluated mesh after applying any enabled modifiers (Stage 4 ready).
   */
  public getEvaluatedMesh(): HalfEdgeMesh | null {
    if (!this.mesh) return null;
    let current = this.mesh;
    for (let i = 0; i < this.modifiers.length; i++) {
      const mod = this.modifiers[i];
      if (mod.enabled) {
        current = mod.apply(current);
      }
    }
    return current;
  }

  public getRenderData(): RenderMeshData | null {
    const mesh = this.getEvaluatedMesh();
    if (!mesh) return null;

    if (
      this.cachedRenderData === null ||
      mesh.dirty.topologyDirty ||
      mesh.dirty.fullAttributesDirty
    ) {
      if (this.cachedMeshVersion !== mesh.dirty.version || this.cachedRenderData === null) {
        this.cachedRenderData = buildRenderMeshData(mesh);
        this.cachedMeshVersion = mesh.dirty.version;
        this.cachedBvh = null; // Rebuild lazily on first raycast
      }
    } else if (this.cachedMeshVersion !== mesh.dirty.version) {
      if (mesh.dirty.dirtyVertexIds.size > 0) {
        const range = updateRenderMeshVertices(
          mesh,
          this.cachedRenderData,
          mesh.dirty.dirtyVertexIds,
        );
        if (range) {
          mesh.dirty.markVertexSlotRange(range.startSlot, range.endSlot);
        }
      }
      this.cachedMeshVersion = mesh.dirty.version;
      this.cachedBvh = null;
    }
    return this.cachedRenderData;
  }

  public getBvh(): BvhTree | null {
    const data = this.getRenderData();
    if (!data) return null;
    if (this.cachedBvh === null) {
      this.cachedBvh = new BvhTree(data);
    }
    return this.cachedBvh;
  }

  public updateWorldMatrices(parentChanged = false): void {
    const localChanged = this.transform.isDirty();
    this.transform.updateLocalMatrix();

    if (this.parent) {
      if (parentChanged || localChanged) {
        mat4Multiply(
          this.transform.worldMatrix,
          this.parent.transform.worldMatrix,
          this.transform.localMatrix,
        );
      }
    } else if (localChanged || parentChanged) {
      mat4Copy(this.transform.worldMatrix, this.transform.localMatrix);
    }

    const mesh = this.mesh;
    if (mesh) {
      aabbTransform(this.worldBounds, mesh.localBounds, this.transform.worldMatrix);
    }

    const cascade = parentChanged || localChanged;
    for (let i = 0; i < this.children.length; i++) {
      this.children[i].updateWorldMatrices(cascade);
    }
  }
}
