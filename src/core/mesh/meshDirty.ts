/**
 * Tracks dirty vertex IDs and GPU vertex slot ranges so the GPU layer can update
 * only modified slices of VBO buffers via gl.bufferSubData without re-uploading EBOs.
 */

export interface BufferRange {
  start: number;
  end: number; // exclusive
}

export class MeshDirtyTracker {
  public topologyDirty = true;
  public fullAttributesDirty = true;
  public readonly dirtyVertexIds = new Set<number>();
  private vertexMin = Infinity;
  private vertexMax = -1;
  private revision = 1;

  public get version(): number {
    return this.revision;
  }

  public markTopologyDirty(): void {
    this.topologyDirty = true;
    this.fullAttributesDirty = true;
    this.dirtyVertexIds.clear();
    this.vertexMin = Infinity;
    this.vertexMax = -1;
    this.revision++;
  }

  public markVertexIdDirty(vertexId: number): void {
    this.dirtyVertexIds.add(vertexId);
    this.revision++;
  }

  public markVertexDirty(vertexSlotIndex: number): void {
    if (vertexSlotIndex < this.vertexMin) this.vertexMin = vertexSlotIndex;
    if (vertexSlotIndex + 1 > this.vertexMax) this.vertexMax = vertexSlotIndex + 1;
    this.revision++;
  }

  public markVertexSlotRange(startSlot: number, endSlot: number): void {
    if (endSlot <= startSlot) return;
    if (startSlot < this.vertexMin) this.vertexMin = startSlot;
    if (endSlot > this.vertexMax) this.vertexMax = endSlot;
  }

  public consumeVertexRange(): BufferRange | null {
    if (this.vertexMax <= this.vertexMin) {
      return null;
    }
    const range: BufferRange = { start: this.vertexMin, end: this.vertexMax };
    this.vertexMin = Infinity;
    this.vertexMax = -1;
    return range;
  }

  public clearAll(): void {
    this.topologyDirty = false;
    this.fullAttributesDirty = false;
    this.dirtyVertexIds.clear();
    this.vertexMin = Infinity;
    this.vertexMax = -1;
  }
}
