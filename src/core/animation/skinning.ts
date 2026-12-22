import type { EntityId } from '../id';

/**
 * Reserved interfaces for vertex skin weights (not implemented in Stage 1).
 * Bindings reference stable HEVertex IDs rather than volatile array offsets.
 */

export interface BoneInfluence {
  readonly boneId: EntityId;
  weight: number; // normalized 0..1
}

export interface VertexWeight {
  readonly vertexId: EntityId;
  /** Up to 4 primary bone influences for hardware skinning on OpenGL ES 3.0 / WebGL 2.0 */
  influences: BoneInfluence[];
}

export interface SkinBinding {
  readonly targetObjectId: EntityId;
  readonly skeletonId: EntityId;
  readonly weightsByVertexId: ReadonlyMap<EntityId, VertexWeight>;
}
