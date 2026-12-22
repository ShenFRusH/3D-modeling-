import type { EntityId } from '../id';

/**
 * Reserved interfaces for keyframe tracks, clips, and timeline state (not implemented in Stage 1).
 */

export type InterpolationMode = 'step' | 'linear' | 'cubic';

export type AnimatableProperty =
  | 'position'
  | 'rotation'
  | 'scale'
  | 'bone.translation'
  | 'bone.rotation'
  | 'bone.scale';

export interface Keyframe<T = number[]> {
  readonly id: EntityId;
  timeSeconds: number;
  value: T;
  interpolation: InterpolationMode;
  inTangent?: T;
  outTangent?: T;
}

export interface AnimationTrack {
  readonly id: EntityId;
  readonly targetId: EntityId; // SceneObject ID or Bone ID
  readonly property: AnimatableProperty;
  readonly keyframes: Keyframe[];
}

export interface AnimationClip {
  readonly id: EntityId;
  name: string;
  durationSeconds: number;
  fps: number;
  readonly tracks: AnimationTrack[];
}

export interface TimelineState {
  activeClipId: EntityId | null;
  currentTimeSeconds: number;
  isPlaying: boolean;
  loop: boolean;
  rangeStartSeconds: number;
  rangeEndSeconds: number;
}
