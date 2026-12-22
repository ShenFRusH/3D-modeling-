import { mat4Create, mat4FromTRS, type Mat4 } from '../math/mat4';
import { vec3, type Vec3 } from '../math/vec3';

/**
 * Local transform component (Position, Euler XYZ rotation in radians, Scale).
 */

export class Transform {
  public readonly position: Vec3 = vec3(0, 0, 0);
  public readonly rotation: Vec3 = vec3(0, 0, 0);
  public readonly scale: Vec3 = vec3(1, 1, 1);

  public readonly localMatrix: Mat4 = mat4Create();
  public readonly worldMatrix: Mat4 = mat4Create();

  private dirty = true;

  public markDirty(): void {
    this.dirty = true;
  }

  public isDirty(): boolean {
    return this.dirty;
  }

  public setPosition(x: number, y: number, z: number): void {
    this.position.x = x;
    this.position.y = y;
    this.position.z = z;
    this.dirty = true;
  }

  public setRotation(rx: number, ry: number, rz: number): void {
    this.rotation.x = rx;
    this.rotation.y = ry;
    this.rotation.z = rz;
    this.dirty = true;
  }

  public setScale(sx: number, sy: number, sz: number): void {
    this.scale.x = sx;
    this.scale.y = sy;
    this.scale.z = sz;
    this.dirty = true;
  }

  public updateLocalMatrix(): Mat4 {
    if (this.dirty) {
      mat4FromTRS(this.localMatrix, this.position, this.rotation, this.scale);
      this.dirty = false;
    }
    return this.localMatrix;
  }
}
