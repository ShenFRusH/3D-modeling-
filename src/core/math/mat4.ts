import type { Vec3 } from './vec3';

/**
 * Column-major 4x4 matrix utilities matching OpenGL ES 3.0 / GLSL ES 3.00 layout.
 * All operations write into caller-supplied Float32Array(16) buffers to avoid GC pressure.
 */

export type Mat4 = Float32Array;

export function mat4Create(): Mat4 {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

export function mat4Identity(out: Mat4): Mat4 {
  out[0] = 1;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = 0;
  out[5] = 1;
  out[6] = 0;
  out[7] = 0;
  out[8] = 0;
  out[9] = 0;
  out[10] = 1;
  out[11] = 0;
  out[12] = 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 1;
  return out;
}

export function mat4Copy(out: Mat4, a: Mat4): Mat4 {
  out.set(a);
  return out;
}

export function mat4Multiply(out: Mat4, a: Mat4, b: Mat4): Mat4 {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
  out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
  out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
  out[8] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[9] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
  out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  return out;
}

/**
 * Builds a TRS matrix (Translate * RotateZ * RotateY * RotateX * Scale) from Euler angles in radians.
 */
export function mat4FromTRS(out: Mat4, pos: Vec3, rotEuler: Vec3, scale: Vec3): Mat4 {
  const cx = Math.cos(rotEuler.x), sx = Math.sin(rotEuler.x);
  const cy = Math.cos(rotEuler.y), sy = Math.sin(rotEuler.y);
  const cz = Math.cos(rotEuler.z), sz = Math.sin(rotEuler.z);

  const m00 = cy * cz;
  const m01 = cz * sx * sy - cx * sz;
  const m02 = cx * cz * sy + sx * sz;

  const m10 = cy * sz;
  const m11 = cx * cz + sx * sy * sz;
  const m12 = cx * sy * sz - cz * sx;

  const m20 = -sy;
  const m21 = cy * sx;
  const m22 = cx * cy;

  out[0] = m00 * scale.x;
  out[1] = m10 * scale.x;
  out[2] = m20 * scale.x;
  out[3] = 0;

  out[4] = m01 * scale.y;
  out[5] = m11 * scale.y;
  out[6] = m21 * scale.y;
  out[7] = 0;

  out[8] = m02 * scale.z;
  out[9] = m12 * scale.z;
  out[10] = m22 * scale.z;
  out[11] = 0;

  out[12] = pos.x;
  out[13] = pos.y;
  out[14] = pos.z;
  out[15] = 1;

  return out;
}

export function mat4Perspective(
  out: Mat4,
  fovYRadians: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 {
  const f = 1.0 / Math.tan(fovYRadians * 0.5);
  const nf = 1 / (near - far);

  out[0] = f / Math.max(aspect, 1e-4);
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;

  out[4] = 0;
  out[5] = f;
  out[6] = 0;
  out[7] = 0;

  out[8] = 0;
  out[9] = 0;
  out[10] = (far + near) * nf;
  out[11] = -1;

  out[12] = 0;
  out[13] = 0;
  out[14] = 2 * far * near * nf;
  out[15] = 0;
  return out;
}

export function mat4Ortho(
  out: Mat4,
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number,
): Mat4 {
  const rl = 1 / Math.max(Math.abs(right - left), 1e-6) * (right >= left ? 1 : -1);
  const tb = 1 / Math.max(Math.abs(top - bottom), 1e-6) * (top >= bottom ? 1 : -1);
  const fn = 1 / Math.max(Math.abs(far - near), 1e-6) * (far >= near ? 1 : -1);

  out[0] = 2 * rl;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;

  out[4] = 0;
  out[5] = 2 * tb;
  out[6] = 0;
  out[7] = 0;

  out[8] = 0;
  out[9] = 0;
  out[10] = -2 * fn;
  out[11] = 0;

  out[12] = -(right + left) * rl;
  out[13] = -(top + bottom) * tb;
  out[14] = -(far + near) * fn;
  out[15] = 1;
  return out;
}

export function mat4LookAt(out: Mat4, eye: Vec3, center: Vec3, up: Vec3): Mat4 {
  let zx = eye.x - center.x;
  let zy = eye.y - center.y;
  let zz = eye.z - center.z;
  let len = Math.sqrt(zx * zx + zy * zy + zz * zz);
  if (len < 1e-8) {
    return mat4Identity(out);
  }
  zx /= len;
  zy /= len;
  zz /= len;

  let xx = up.y * zz - up.z * zy;
  let xy = up.z * zx - up.x * zz;
  let xz = up.x * zy - up.y * zx;
  len = Math.sqrt(xx * xx + xy * xy + xz * xz);
  if (len < 1e-8) {
    xx = 1;
    xy = 0;
    xz = 0;
  } else {
    xx /= len;
    xy /= len;
    xz /= len;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;

  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;

  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;

  out[12] = -(xx * eye.x + xy * eye.y + xz * eye.z);
  out[13] = -(yx * eye.x + yy * eye.y + yz * eye.z);
  out[14] = -(zx * eye.x + zy * eye.y + zz * eye.z);
  out[15] = 1;

  return out;
}

/**
 * Inverts a 4x4 matrix. Returns false if singular.
 */
export function mat4Invert(out: Mat4, a: Mat4): boolean {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) {
    return false;
  }
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return true;
}

/**
 * Computes the upper-left 3x3 inverse-transpose normal matrix from a 4x4 model matrix.
 */
export function mat3NormalFromMat4(out9: Float32Array, m: Mat4): boolean {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];

  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;

  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (Math.abs(det) < 1e-12) {
    out9[0] = 1; out9[1] = 0; out9[2] = 0;
    out9[3] = 0; out9[4] = 1; out9[5] = 0;
    out9[6] = 0; out9[7] = 0; out9[8] = 1;
    return false;
  }
  det = 1.0 / det;

  // Transposed cofactor matrix / det
  out9[0] = b01 * det;
  out9[1] = b11 * det;
  out9[2] = b21 * det;

  out9[3] = (-a22 * a01 + a02 * a21) * det;
  out9[4] = (a22 * a00 - a02 * a20) * det;
  out9[5] = (-a21 * a00 + a01 * a20) * det;

  out9[6] = (a12 * a01 - a02 * a11) * det;
  out9[7] = (-a12 * a00 + a02 * a10) * det;
  out9[8] = (a11 * a00 - a01 * a10) * det;
  return true;
}

export function mat4TransformPoint(out: Vec3, m: Mat4, p: Vec3): Vec3 {
  const x = p.x, y = p.y, z = p.z;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
  out.x = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  out.y = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  out.z = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
  return out;
}

/**
 * Builds a pure rotation 4x4 matrix (Rz * Ry * Rx) matching mat4FromTRS.
 */
export function mat4RotationFromEulerXYZ(out: Mat4, rotEuler: Vec3): Mat4 {
  const cx = Math.cos(rotEuler.x), sx = Math.sin(rotEuler.x);
  const cy = Math.cos(rotEuler.y), sy = Math.sin(rotEuler.y);
  const cz = Math.cos(rotEuler.z), sz = Math.sin(rotEuler.z);

  out[0] = cy * cz;
  out[1] = cy * sz;
  out[2] = -sy;
  out[3] = 0;

  out[4] = cz * sx * sy - cx * sz;
  out[5] = cx * cz + sx * sy * sz;
  out[6] = cy * sx;
  out[7] = 0;

  out[8] = cx * cz * sy + sx * sz;
  out[9] = cx * sy * sz - cz * sx;
  out[10] = cx * cy;
  out[11] = 0;

  out[12] = 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 1;
  return out;
}

/**
 * Builds a rotation matrix around an arbitrary unit axis (Rodrigues formula).
 */
export function mat4FromAxisAngle(out: Mat4, axis: Vec3, angleRadians: number): Mat4 {
  let x = axis.x, y = axis.y, z = axis.z;
  const len = Math.hypot(x, y, z);
  if (len < 1e-8) return mat4Identity(out);
  x /= len; y /= len; z /= len;

  const s = Math.sin(angleRadians);
  const c = Math.cos(angleRadians);
  const t = 1 - c;

  out[0] = x * x * t + c;
  out[1] = y * x * t + z * s;
  out[2] = z * x * t - y * s;
  out[3] = 0;

  out[4] = x * y * t - z * s;
  out[5] = y * y * t + c;
  out[6] = z * y * t + x * s;
  out[7] = 0;

  out[8] = x * z * t + y * s;
  out[9] = y * z * t - x * s;
  out[10] = z * z * t + c;
  out[11] = 0;

  out[12] = 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 1;
  return out;
}

/**
 * Extracts Euler XYZ angles (in radians) from a column-major rotation matrix built as Rz * Ry * Rx.
 */
export function eulerXYZFromRotationMatrix(m: Mat4): Vec3 {
  const m20 = Math.max(-1, Math.min(1, m[2]));
  const ry = Math.asin(-m20);

  if (Math.abs(m20) < 0.99999) {
    return {
      x: Math.atan2(m[6], m[10]),
      y: ry,
      z: Math.atan2(m[1], m[0]),
    };
  }
  return {
    x: Math.atan2(-m[9], m[5]),
    y: ry,
    z: 0,
  };
}

const _rotBeforeScratch = mat4Create();
const _rotDeltaScratch = mat4Create();
const _rotAfterScratch = mat4Create();

/**
 * Composes an incremental rotation around `axis` (in parent/world space) onto `eulerBefore`.
 */
export function composeAxisRotationEuler(
  eulerBefore: Vec3,
  axis: Vec3,
  angleRadians: number,
): Vec3 {
  mat4RotationFromEulerXYZ(_rotBeforeScratch, eulerBefore);
  mat4FromAxisAngle(_rotDeltaScratch, axis, angleRadians);
  mat4Multiply(_rotAfterScratch, _rotDeltaScratch, _rotBeforeScratch);
  return eulerXYZFromRotationMatrix(_rotAfterScratch);
}
