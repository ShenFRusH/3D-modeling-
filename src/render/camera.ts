import {
  mat4Create,
  mat4LookAt,
  mat4Multiply,
  mat4Ortho,
  mat4Perspective,
  type Mat4,
} from '../core/math/mat4';
import { vec3, vec3Normalize, type Vec3 } from '../core/math/vec3';
import {
  computeViewAnglesForNormal,
  getViewPresetInfo,
  type CameraProjectionMode,
  type CameraViewPreset,
} from '../core/tools/sectionPlane';

/**
 * Orbit camera tailored for touch and mouse 3D modeling workflows:
 * - 1-finger drag / LMB drag: orbit (yaw / pitch)
 * - 2-finger drag / RMB / Shift+LMB drag: pan target in camera screen plane
 * - Pinch / Wheel: exponential zoom toward target
 * - Supports Perspective & Orthographic projection plus CAD preset views
 */

const MIN_DISTANCE = 1.2;
const MAX_DISTANCE = 65.0;
const MIN_PITCH = -Math.PI * 0.4999;
const MAX_PITCH = Math.PI * 0.4999;

export class OrbitCamera {
  public readonly target: Vec3 = vec3(0, 0, 0);
  public yaw = Math.PI * 0.24; // ~43°
  public pitch = 0.50; // ~29° above horizon
  public distance = 8.4;
  public fovYRadians = (45 * Math.PI) / 180;
  public near = 0.1;
  public far = 200.0;
  public aspect = 16 / 9;
  public projectionMode: CameraProjectionMode = 'perspective';

  public readonly position: Vec3 = vec3();
  public readonly viewMatrix: Mat4 = mat4Create();
  public readonly projectionMatrix: Mat4 = mat4Create();
  public readonly viewProjectionMatrix: Mat4 = mat4Create();

  private readonly worldUp: Vec3 = vec3(0, 1, 0);
  private readonly poleUp: Vec3 = vec3(0, 0, -1);
  private readonly right: Vec3 = vec3(1, 0, 0);
  private readonly camUp: Vec3 = vec3(0, 1, 0);
  private readonly forward: Vec3 = vec3(0, 0, -1);

  private dirty = true;

  constructor() {
    this.updateMatrices();
  }

  public reset(): void {
    this.target.x = 0;
    this.target.y = 0;
    this.target.z = 0;
    this.yaw = Math.PI * 0.24;
    this.pitch = 0.50;
    this.distance = 8.4;
    this.projectionMode = 'perspective';
    this.dirty = true;
    this.updateMatrices();
  }

  public setProjectionMode(mode: CameraProjectionMode): void {
    if (this.projectionMode !== mode) {
      this.projectionMode = mode;
      this.dirty = true;
      this.updateMatrices();
    }
  }

  public setViewPreset(preset: CameraViewPreset): void {
    const info = getViewPresetInfo(preset);
    this.yaw = info.yaw;
    this.pitch = info.pitch;
    this.projectionMode = info.projection;
    this.dirty = true;
    this.updateMatrices();
  }

  public alignToNormal(normal: Vec3, ortho = true): void {
    const angles = computeViewAnglesForNormal(normal);
    this.yaw = angles.yaw;
    this.pitch = angles.pitch;
    if (ortho) {
      this.projectionMode = 'ortho';
    }
    this.dirty = true;
    this.updateMatrices();
  }

  public setTarget(center: Vec3, distance?: number): void {
    this.target.x = center.x;
    this.target.y = center.y;
    this.target.z = center.z;
    if (distance !== undefined) {
      this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, distance));
    }
    this.dirty = true;
    this.updateMatrices();
  }

  public setAspect(aspect: number): void {
    const safe = Math.max(0.1, aspect);
    if (Math.abs(safe - this.aspect) > 1e-4) {
      this.aspect = safe;
      this.dirty = true;
    }
  }

  public orbit(deltaX: number, deltaY: number, sensitivity = 0.0065): void {
    this.yaw -= deltaX * sensitivity;
    this.pitch += deltaY * sensitivity;
    if (this.pitch < MIN_PITCH) this.pitch = MIN_PITCH;
    if (this.pitch > MAX_PITCH) this.pitch = MAX_PITCH;
    this.dirty = true;
  }

  public pan(deltaX: number, deltaY: number): void {
    this.updateMatrices();
    // Scale pan speed proportionally to camera distance for natural 1:1 feel
    const panScale = this.distance * 0.00145;
    this.target.x += (-this.right.x * deltaX + this.camUp.x * deltaY) * panScale;
    this.target.y += (-this.right.y * deltaX + this.camUp.y * deltaY) * panScale;
    this.target.z += (-this.right.z * deltaX + this.camUp.z * deltaY) * panScale;
    this.dirty = true;
  }

  public zoomByFactor(factor: number): void {
    const next = this.distance * factor;
    this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, next));
    this.dirty = true;
  }

  public zoomWheel(deltaY: number): void {
    const factor = Math.exp(deltaY * 0.0011);
    this.zoomByFactor(factor);
  }

  public getForwardVector(): Vec3 {
    this.updateMatrices();
    return { x: this.forward.x, y: this.forward.y, z: this.forward.z };
  }

  public updateMatrices(): void {
    if (!this.dirty) return;

    const cosPitch = Math.cos(this.pitch);
    const offsetX = this.distance * cosPitch * Math.sin(this.yaw);
    const offsetY = this.distance * Math.sin(this.pitch);
    const offsetZ = this.distance * cosPitch * Math.cos(this.yaw);

    this.position.x = this.target.x + offsetX;
    this.position.y = this.target.y + offsetY;
    this.position.z = this.target.z + offsetZ;

    // Avoid lookAt pole singularity on exact Top/Bottom views
    const nearPole = Math.abs(this.pitch) > Math.PI * 0.485;
    let up = this.worldUp;
    if (nearPole) {
      const sign = this.pitch >= 0 ? -1 : 1;
      this.poleUp.x = Math.sin(this.yaw) * sign;
      this.poleUp.y = 0;
      this.poleUp.z = Math.cos(this.yaw) * sign;
      up = this.poleUp;
    }

    mat4LookAt(this.viewMatrix, this.position, this.target, up);
    if (this.projectionMode === 'ortho') {
      const halfH = this.distance * Math.tan(this.fovYRadians * 0.5);
      const halfW = halfH * this.aspect;
      mat4Ortho(this.projectionMatrix, -halfW, halfW, -halfH, halfH, -60.0, this.far);
    } else {
      mat4Perspective(this.projectionMatrix, this.fovYRadians, this.aspect, this.near, this.far);
    }
    mat4Multiply(this.viewProjectionMatrix, this.projectionMatrix, this.viewMatrix);

    // Derive camera basis vectors directly from viewMatrix rows (zero alloc)
    this.right.x = this.viewMatrix[0];
    this.right.y = this.viewMatrix[4];
    this.right.z = this.viewMatrix[8];
    vec3Normalize(this.right, this.right);

    this.camUp.x = this.viewMatrix[1];
    this.camUp.y = this.viewMatrix[5];
    this.camUp.z = this.viewMatrix[9];
    vec3Normalize(this.camUp, this.camUp);

    this.forward.x = -this.viewMatrix[2];
    this.forward.y = -this.viewMatrix[6];
    this.forward.z = -this.viewMatrix[10];
    vec3Normalize(this.forward, this.forward);

    this.dirty = false;
  }
}
