import type { Mat4 } from '../math/mat4';
import {
  vec3,
  vec3Cross,
  vec3Dot,
  vec3Normalize,
  type Vec3,
} from '../math/vec3';
import type { SceneObject } from '../scene/sceneObject';
import type { Ray } from '../spatial/bvh';
import { distPointToSegment2D, intersectRayPlane, projectWorldPoint } from './gizmoMath';

/**
 * Pure math helpers for CAD views, orthographic projection, camera center lock,
 * and interactive section/clipping planes.
 */

export type CameraViewPreset = 'perspective' | 'top' | 'front' | 'right';

export type CameraProjectionMode = 'perspective' | 'ortho';

export type SectionAxis = 'x' | 'y' | 'z' | 'custom';

export interface SectionPlaneState {
  enabled: boolean;
  axis: SectionAxis;
  point: Vec3;
  normal: Vec3; // unit vector pointing toward the CLIPPED-AWAY side when flipped === false
  flipped: boolean;
  showPlane: boolean;
  drawMode: boolean;
  size: number; // half-extent for visual plane quad
}

export interface ClipPlaneUniform {
  normal: Vec3;
  offset: number; // fragments with dot(worldPos, normal) - offset > 0 are clipped
}

export interface SectionPlaneBasis {
  u: Vec3;
  v: Vec3;
  n: Vec3;
}

export interface ViewPresetInfo {
  id: CameraViewPreset;
  label: string;
  yaw: number;
  pitch: number;
  projection: CameraProjectionMode;
}

export const VIEW_PRESETS: ReadonlyArray<ViewPresetInfo> = [
  { id: 'perspective', label: '3D', yaw: Math.PI * 0.24, pitch: 0.5, projection: 'perspective' },
  { id: 'top', label: 'Сверху', yaw: 0, pitch: Math.PI * 0.4999, projection: 'ortho' },
  { id: 'front', label: 'Спереди', yaw: 0, pitch: 0, projection: 'ortho' },
  { id: 'right', label: 'Справа', yaw: Math.PI * 0.5, pitch: 0, projection: 'ortho' },
];

export function getViewPresetInfo(preset: CameraViewPreset): ViewPresetInfo {
  return VIEW_PRESETS.find((p) => p.id === preset) ?? VIEW_PRESETS[0];
}

/**
 * Returns true when single-finger / left-mouse drag should pan the camera
 * instead of orbiting (all orthographic views except 3D ortho).
 */
export function shouldSingleDragPanInView(
  activeView: CameraViewPreset | 'section' | null,
  projectionMode: CameraProjectionMode,
): boolean {
  return projectionMode === 'ortho' && activeView !== 'perspective';
}

/**
 * Returns true when two-finger horizontal swipe should cycle views.
 * In 3D (perspective or ortho), two-finger gestures only pan and zoom.
 */
export function shouldAllowTwoFingerViewSwipe(
  activeView: CameraViewPreset | 'section' | null,
  projectionMode: CameraProjectionMode,
): boolean {
  return (
    projectionMode === 'ortho' &&
    activeView !== 'perspective' &&
    activeView !== null
  );
}

/**
 * Cycles strictly through the 4 standard views: 3D -> Сверху -> Спереди -> Справа -> 3D.
 */
export function cycleViewPreset(
  current: CameraViewPreset | 'section' | null,
  direction: 'next' | 'prev',
): CameraViewPreset {
  const count = VIEW_PRESETS.length;
  const idx = VIEW_PRESETS.findIndex((p) => p.id === current);
  if (idx === -1) {
    return direction === 'next' ? VIEW_PRESETS[0].id : VIEW_PRESETS[count - 1].id;
  }
  const nextIdx = direction === 'next' ? (idx + 1) % count : (idx - 1 + count) % count;
  return VIEW_PRESETS[nextIdx].id;
}

/**
 * Human-readable Russian label for the active viewport view badge.
 */
export function formatActiveViewLabel(
  activeView: CameraViewPreset | 'section' | null,
  projectionMode: CameraProjectionMode,
): string {
  const projSuffix = projectionMode === 'ortho' ? ' · Орто' : '';
  if (activeView === 'section') {
    return `Плоскость${projSuffix}`;
  }
  if (activeView === 'perspective' || activeView === null) {
    return projectionMode === 'ortho' ? '3D · Орто' : '3D';
  }
  const info = getViewPresetInfo(activeView);
  return `${info.label}${projSuffix}`;
}

/**
 * Detects a deliberate two-finger horizontal swipe while ignoring pinch-zoom
 * and mostly vertical two-finger panning.
 * Swipe left -> 'next' view, swipe right -> 'prev' view.
 */
export function detectTwoFingerViewSwipe(
  startCenterX: number,
  startCenterY: number,
  currentCenterX: number,
  currentCenterY: number,
  startPinchDist: number,
  currentPinchDist: number,
  minSwipePx = 72,
): 'next' | 'prev' | null {
  const dx = currentCenterX - startCenterX;
  const dy = currentCenterY - startCenterY;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  if (absDx < minSwipePx || absDx <= absDy * 1.45) return null;
  if (startPinchDist > 1) {
    const distRatio = Math.abs(currentPinchDist - startPinchDist) / startPinchDist;
    if (distRatio >= 0.35) return null;
  }
  return dx < 0 ? 'next' : 'prev';
}

export function createDefaultSectionPlane(): SectionPlaneState {
  return {
    enabled: false,
    axis: 'x',
    point: { x: 0, y: 0, z: 0 },
    normal: { x: 1, y: 0, z: 0 },
    flipped: false,
    showPlane: true,
    drawMode: false,
    size: 2.2,
  };
}

export function getEffectiveClipPlane(
  state: SectionPlaneState,
): ClipPlaneUniform | null {
  if (!state.enabled) return null;
  const len = Math.hypot(state.normal.x, state.normal.y, state.normal.z);
  if (len < 1e-6) return null;
  const sign = state.flipped ? -1 : 1;
  const nx = (state.normal.x / len) * sign;
  const ny = (state.normal.y / len) * sign;
  const nz = (state.normal.z / len) * sign;
  const offset = state.point.x * nx + state.point.y * ny + state.point.z * nz;
  return {
    normal: { x: nx, y: ny, z: nz },
    offset,
  };
}

export function getSectionPlaneSignedOffset(state: SectionPlaneState): number {
  const eff = getEffectiveClipPlane({ ...state, enabled: true });
  return eff ? eff.offset : 0;
}

export function isPointClippedByPlane(
  clip: ClipPlaneUniform | null | undefined,
  worldPoint: Vec3,
  epsilon = 1e-4,
): boolean {
  if (!clip) return false;
  const d =
    worldPoint.x * clip.normal.x +
    worldPoint.y * clip.normal.y +
    worldPoint.z * clip.normal.z -
    clip.offset;
  return d > epsilon;
}

/**
 * Clips a ray against the kept half-space dot(p, n) <= offset.
 * Returns parameter range [tMin, tMax] along the ray (with t >= 0), or null if fully clipped.
 */
export function clipRayToKeepHalfSpace(
  ray: Ray,
  clip: ClipPlaneUniform | null | undefined,
  maxDistance = Infinity,
): [number, number] | null {
  if (!clip) {
    return [0, maxDistance];
  }
  const dOrigin =
    ray.origin.x * clip.normal.x +
    ray.origin.y * clip.normal.y +
    ray.origin.z * clip.normal.z -
    clip.offset;
  const denom =
    ray.direction.x * clip.normal.x +
    ray.direction.y * clip.normal.y +
    ray.direction.z * clip.normal.z;

  if (Math.abs(denom) < 1e-7) {
    return dOrigin <= 1e-4 ? [0, maxDistance] : null;
  }

  const tPlane = -dOrigin / denom;
  if (denom > 0) {
    // Ray moves toward clipped half-space: keep t <= tPlane
    if (tPlane < 0) return null;
    return [0, Math.min(maxDistance, tPlane)];
  }
  // Ray moves toward kept half-space: keep t >= tPlane
  const tEnter = Math.max(0, tPlane);
  if (tEnter > maxDistance) return null;
  return [tEnter, maxDistance];
}

export function getAxisNormal(axis: 'x' | 'y' | 'z'): Vec3 {
  if (axis === 'x') return { x: 1, y: 0, z: 0 };
  if (axis === 'y') return { x: 0, y: 1, z: 0 };
  return { x: 0, y: 0, z: 1 };
}

export function setSectionAxis(
  state: SectionPlaneState,
  axis: 'x' | 'y' | 'z',
  anchorPoint?: Vec3,
): SectionPlaneState {
  const pt = anchorPoint
    ? { x: anchorPoint.x, y: anchorPoint.y, z: anchorPoint.z }
    : { ...state.point };
  return {
    ...state,
    axis,
    point: pt,
    normal: getAxisNormal(axis),
    flipped: false,
    drawMode: false,
  };
}

export function flipSectionPlane(state: SectionPlaneState): SectionPlaneState {
  return {
    ...state,
    flipped: !state.flipped,
  };
}

export function setSectionOffset(
  state: SectionPlaneState,
  offset: number,
): SectionPlaneState {
  const eff = getEffectiveClipPlane({ ...state, enabled: true });
  if (!eff) return state;
  const current = eff.offset;
  const delta = offset - current;
  return {
    ...state,
    point: {
      x: state.point.x + eff.normal.x * delta,
      y: state.point.y + eff.normal.y * delta,
      z: state.point.z + eff.normal.z * delta,
    },
  };
}

export function setSectionTiltAngles(
  state: SectionPlaneState,
  yawDeg: number,
  pitchDeg: number,
): SectionPlaneState {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = Math.max(-89, Math.min(89, pitchDeg)) * (Math.PI / 180);
  const cp = Math.cos(pitch);
  const normal: Vec3 = {
    x: cp * Math.sin(yaw),
    y: Math.sin(pitch),
    z: cp * Math.cos(yaw),
  };
  vec3Normalize(normal, normal);
  return {
    ...state,
    axis: 'custom',
    normal,
    flipped: false,
  };
}

export function getSectionNormalAnglesDeg(state: SectionPlaneState): {
  yawDeg: number;
  pitchDeg: number;
} {
  const eff = getEffectiveClipPlane({ ...state, enabled: true });
  const n = eff ? eff.normal : state.normal;
  const yawDeg = (Math.atan2(n.x, n.z) * 180) / Math.PI;
  const pitchDeg = (Math.asin(Math.max(-1, Math.min(1, n.y))) * 180) / Math.PI;
  return { yawDeg, pitchDeg };
}

export function computeSectionPlaneBasis(normal: Vec3): SectionPlaneBasis {
  const n = vec3(normal.x, normal.y, normal.z);
  vec3Normalize(n, n);
  const ref = Math.abs(n.y) < 0.92 ? vec3(0, 1, 0) : vec3(1, 0, 0);
  const u = vec3Cross(vec3(), ref, n);
  vec3Normalize(u, u);
  const v = vec3Cross(vec3(), n, u);
  vec3Normalize(v, v);
  return { u, v, n };
}

/**
 * Creates a cutting plane passing through a line dragged across the 3D viewport
 * (like AutoCAD / ArchiCAD Section Line tool). The plane is perpendicular to the
 * viewing plane and slices along the drawn screen line.
 */
export function createSectionPlaneFromScreenLine(
  state: SectionPlaneState,
  startRay: Ray,
  endRay: Ray,
  cameraForward: Vec3,
  fallbackCenter: Vec3,
): SectionPlaneState | null {
  const fwd = vec3(cameraForward.x, cameraForward.y, cameraForward.z);
  vec3Normalize(fwd, fwd);

  const pStart = intersectRayPlane(startRay, fallbackCenter, fwd);
  const pEnd = intersectRayPlane(endRay, fallbackCenter, fwd);
  if (!pStart || !pEnd) return null;

  const lineDir = vec3(
    pEnd.x - pStart.x,
    pEnd.y - pStart.y,
    pEnd.z - pStart.z,
  );
  const lineLen = Math.hypot(lineDir.x, lineDir.y, lineDir.z);
  if (lineLen < 0.05) return null;
  lineDir.x /= lineLen;
  lineDir.y /= lineLen;
  lineDir.z /= lineLen;

  // Normal lies perpendicular to both the drawn cut line and the camera viewing direction
  const normal = vec3Cross(vec3(), lineDir, fwd);
  const nLen = Math.hypot(normal.x, normal.y, normal.z);
  if (nLen < 1e-5) return null;
  normal.x /= nLen;
  normal.y /= nLen;
  normal.z /= nLen;

  const mid: Vec3 = {
    x: (pStart.x + pEnd.x) * 0.5,
    y: (pStart.y + pEnd.y) * 0.5,
    z: (pStart.z + pEnd.z) * 0.5,
  };

  return {
    ...state,
    enabled: true,
    axis: 'custom',
    point: mid,
    normal,
    flipped: false,
    showPlane: true,
    drawMode: false,
  };
}

/**
 * Computes the world-space normal handle endpoints for the interactive section plane gizmo.
 */
export function getSectionHandleSegment(
  state: SectionPlaneState,
  handleLength = 1.25,
): { center: Vec3; tip: Vec3; normal: Vec3 } | null {
  const eff = getEffectiveClipPlane(state);
  if (!eff) return null;
  const center = { x: state.point.x, y: state.point.y, z: state.point.z };
  const tip = {
    x: center.x + eff.normal.x * handleLength,
    y: center.y + eff.normal.y * handleLength,
    z: center.z + eff.normal.z * handleLength,
  };
  return { center, tip, normal: eff.normal };
}

/**
 * Hit-tests the 3D drag handle (center disc + normal arrow shaft & tip) of an active section plane.
 */
export function hitTestSectionPlaneHandle(
  screenX: number,
  screenY: number,
  state: SectionPlaneState,
  vpMatrix: Mat4,
  viewportWidth: number,
  viewportHeight: number,
  handleLength = 1.25,
  hitRadiusPx = 26,
): boolean {
  if (!state.enabled || !state.showPlane) return false;
  const seg = getSectionHandleSegment(state, handleLength);
  if (!seg) return false;
  const projA = projectWorldPoint(seg.center, vpMatrix, viewportWidth, viewportHeight);
  const projB = projectWorldPoint(seg.tip, vpMatrix, viewportWidth, viewportHeight);
  if (!projA.visible && !projB.visible) return false;
  if (projA.visible && Math.hypot(screenX - projA.x, screenY - projA.y) <= hitRadiusPx) {
    return true;
  }
  if (projB.visible && Math.hypot(screenX - projB.x, screenY - projB.y) <= hitRadiusPx) {
    return true;
  }
  if (projA.visible && projB.visible) {
    const d = distPointToSegment2D(screenX, screenY, projA.x, projA.y, projB.x, projB.y);
    return d <= hitRadiusPx * 0.78;
  }
  return false;
}

/**
 * Computes world-space geometric center and approximate bounding radius of a SceneObject
 * (works for primitives, edited meshes, and groups).
 */
export function computeObjectWorldCenterAndRadius(
  obj: SceneObject | undefined | null,
): { center: Vec3; radius: number } | null {
  if (!obj) return null;
  const b = obj.worldBounds;
  const hasValidBounds =
    Number.isFinite(b.minX) &&
    Number.isFinite(b.maxX) &&
    b.maxX >= b.minX &&
    b.maxY >= b.minY &&
    b.maxZ >= b.minZ;

  if (hasValidBounds) {
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const rx = (b.maxX - b.minX) * 0.5;
    const ry = (b.maxY - b.minY) * 0.5;
    const rz = (b.maxZ - b.minZ) * 0.5;
    return {
      center: { x: cx, y: cy, z: cz },
      radius: Math.max(0.5, Math.hypot(rx, ry, rz)),
    };
  }

  const m = obj.transform.worldMatrix;
  return {
    center: { x: m[12], y: m[13], z: m[14] },
    radius: 1.0,
  };
}

/**
 * Computes camera yaw/pitch looking straight along `-normal` so the camera faces the section cut.
 */
export function computeViewAnglesForNormal(normal: Vec3): {
  yaw: number;
  pitch: number;
} {
  const n = vec3(normal.x, normal.y, normal.z);
  vec3Normalize(n, n);
  const yaw = Math.atan2(n.x, n.z);
  const pitch = Math.max(
    -Math.PI * 0.4999,
    Math.min(Math.PI * 0.4999, Math.asin(Math.max(-1, Math.min(1, n.y)))),
  );
  return { yaw, pitch };
}

export function isVec3AlmostEqual(a: Vec3, b: Vec3, eps = 1e-4): boolean {
  return (
    Math.abs(a.x - b.x) <= eps &&
    Math.abs(a.y - b.y) <= eps &&
    Math.abs(a.z - b.z) <= eps
  );
}

export { vec3Dot };
