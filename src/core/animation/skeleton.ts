import type { EntityId } from '../id';
import type { Mat4 } from '../math/mat4';
import type { Vec3 } from '../math/vec3';

/**
 * Reserved interfaces for future skeletal rigging (not implemented in Stage 1).
 * Bones reference stable EntityIds so animation rigs survive scene reloads.
 */

export interface JointTransform {
  translation: Vec3;
  rotationQuat: [number, number, number, number]; // x, y, z, w
  scale: Vec3;
}

export interface Bone {
  readonly id: EntityId;
  name: string;
  parentBoneId: EntityId | null;
  bindPose: JointTransform;
  inverseBindMatrix: Mat4;
}

export interface Skeleton {
  readonly id: EntityId;
  name: string;
  readonly rootBoneId: EntityId;
  readonly bones: ReadonlyMap<EntityId, Bone>;
}
