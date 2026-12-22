import { mat4Create, type Mat4 } from '../core/math/mat4';
import type { Vec3 } from '../core/math/vec3';
import {
  WORLD_GIZMO_BASIS,
  type GizmoAxis,
  type GizmoBasis,
  type GizmoMode,
} from '../core/tools/gizmoMath';
import {
  GIZMO_FRAGMENT_SHADER,
  GIZMO_VERTEX_SHADER,
  createProgram,
} from './shaders';

/**
 * Renders 3D Translate, Rotate, and Scale gizmos in a dedicated overlay depth pass
 * so handles always stay visible over scene geometry while sorting cleanly against each other.
 */

interface MeshSlice {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  vertexCount: number;
}

function createCylinderAndConeBuffers(
  gl: WebGL2RenderingContext,
  shaftRadius: number,
  shaftLength: number,
  tipType: 'cone' | 'box' | 'none',
  axis: 'x' | 'y' | 'z',
): MeshSlice {
  const verts: number[] = [];
  const segs = 12;

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    const mapAxis = (x: number, y: number, z: number): [number, number, number] => {
      // Canonical axis is +Y
      if (axis === 'y') return [x, y, z];
      if (axis === 'x') return [y, -x, z];
      return [x, z, -y]; // z -> flip Y into +Z? Let's map (0,1,0) -> (0,0,1)
    };
    const mapZ = (x: number, y: number, z: number): [number, number, number] => {
      if (axis === 'y') return [x, y, z];
      if (axis === 'x') return [y, x, -z];
      return [x, -z, y];
    };
    void mapAxis;

    const [pax, pay, paz] = mapZ(ax, ay, az);
    const [pbx, pby, pbz] = mapZ(bx, by, bz);
    const [pcx, pcy, pcz] = mapZ(cx, cy, cz);
    const [pnx, pny, pnz] = mapZ(nx, ny, nz);

    verts.push(
      pax, pay, paz, pnx, pny, pnz,
      pbx, pby, pbz, pnx, pny, pnz,
      pcx, pcy, pcz, pnx, pny, pnz,
    );
  };

  // Shaft along +Y from 0.14 to shaftLength
  const yStart = 0.12;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = Math.cos(a0) * shaftRadius;
    const z0 = Math.sin(a0) * shaftRadius;
    const x1 = Math.cos(a1) * shaftRadius;
    const z1 = Math.sin(a1) * shaftRadius;

    pushTri(x0, yStart, z0, x1, yStart, z1, x1, shaftLength, z1);
    pushTri(x0, yStart, z0, x1, shaftLength, z1, x0, shaftLength, z0);
  }

  if (tipType === 'cone') {
    const coneRadius = 0.085;
    const tipY = 1.05;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const x0 = Math.cos(a0) * coneRadius;
      const z0 = Math.sin(a0) * coneRadius;
      const x1 = Math.cos(a1) * coneRadius;
      const z1 = Math.sin(a1) * coneRadius;

      pushTri(x0, shaftLength, z0, x1, shaftLength, z1, 0, tipY, 0);
      pushTri(x1, shaftLength, z1, x0, shaftLength, z0, 0, shaftLength, 0);
    }
  } else if (tipType === 'box') {
    const b = 0.075;
    const y0 = shaftLength;
    const y1 = shaftLength + b * 2;
    const corners: Array<[number, number, number]> = [
      [-b, y0, b], [b, y0, b], [b, y1, b], [-b, y1, b],
      [-b, y0, -b], [b, y0, -b], [b, y1, -b], [-b, y1, -b],
    ];
    const quads = [
      [0, 1, 2, 3], [5, 4, 7, 6], [1, 5, 6, 2],
      [4, 0, 3, 7], [3, 2, 6, 7], [4, 5, 1, 0],
    ];
    for (const [i0, i1, i2, i3] of quads) {
      const c0 = corners[i0], c1 = corners[i1], c2 = corners[i2], c3 = corners[i3];
      pushTri(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
      pushTri(c0[0], c0[1], c0[2], c2[0], c2[1], c2[2], c3[0], c3[1], c3[2]);
    }
  }

  return uploadLitSlice(gl, new Float32Array(verts));
}

function createCenterBoxBuffer(gl: WebGL2RenderingContext, halfSize: number): MeshSlice {
  const verts: number[] = [];
  const b = halfSize;
  const corners: Array<[number, number, number]> = [
    [-b, -b, b], [b, -b, b], [b, b, b], [-b, b, b],
    [-b, -b, -b], [b, -b, -b], [b, b, -b], [-b, b, -b],
  ];
  const quads = [
    [0, 1, 2, 3], [5, 4, 7, 6], [1, 5, 6, 2],
    [4, 0, 3, 7], [3, 2, 6, 7], [4, 5, 1, 0],
  ];
  for (const [i0, i1, i2, i3] of quads) {
    const c0 = corners[i0], c1 = corners[i1], c2 = corners[i2], c3 = corners[i3];
    const ux = c1[0] - c0[0], uy = c1[1] - c0[1], uz = c1[2] - c0[2];
    const vx = c2[0] - c0[0], vy = c2[1] - c0[1], vz = c2[2] - c0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    verts.push(
      c0[0], c0[1], c0[2], nx, ny, nz,
      c1[0], c1[1], c1[2], nx, ny, nz,
      c2[0], c2[1], c2[2], nx, ny, nz,
      c0[0], c0[1], c0[2], nx, ny, nz,
      c2[0], c2[1], c2[2], nx, ny, nz,
      c3[0], c3[1], c3[2], nx, ny, nz,
    );
  }
  return uploadLitSlice(gl, new Float32Array(verts));
}

function createRingTorusBuffer(
  gl: WebGL2RenderingContext,
  axis: 'x' | 'y' | 'z',
  majorR = 0.88,
  minorR = 0.028,
): MeshSlice {
  const verts: number[] = [];
  const majorSegs = 40;
  const minorSegs = 8;

  const mapPt = (x: number, y: number, z: number): [number, number, number] => {
    if (axis === 'y') return [x, y, z]; // ring in XZ plane
    if (axis === 'x') return [y, x, -z]; // ring in YZ plane
    return [x, -z, y]; // ring in XY plane
  };

  for (let i = 0; i < majorSegs; i++) {
    const u0 = (i / majorSegs) * Math.PI * 2;
    const u1 = ((i + 1) / majorSegs) * Math.PI * 2;
    const cu0 = Math.cos(u0), su0 = Math.sin(u0);
    const cu1 = Math.cos(u1), su1 = Math.sin(u1);

    for (let j = 0; j < minorSegs; j++) {
      const v0 = (j / minorSegs) * Math.PI * 2;
      const v1 = ((j + 1) / minorSegs) * Math.PI * 2;
      const cv0 = Math.cos(v0), sv0 = Math.sin(v0);
      const cv1 = Math.cos(v1), sv1 = Math.sin(v1);

      const p00 = mapPt((majorR + minorR * cv0) * cu0, minorR * sv0, (majorR + minorR * cv0) * su0);
      const p10 = mapPt((majorR + minorR * cv0) * cu1, minorR * sv0, (majorR + minorR * cv0) * su1);
      const p11 = mapPt((majorR + minorR * cv1) * cu1, minorR * sv1, (majorR + minorR * cv1) * su1);
      const p01 = mapPt((majorR + minorR * cv1) * cu0, minorR * sv1, (majorR + minorR * cv1) * su0);

      const n00 = mapPt(cv0 * cu0, sv0, cv0 * su0);
      const n10 = mapPt(cv0 * cu1, sv0, cv0 * su1);
      const n11 = mapPt(cv1 * cu1, sv1, cv1 * su1);
      const n01 = mapPt(cv1 * cu0, sv1, cv1 * su0);

      verts.push(
        ...p00, ...n00,
        ...p10, ...n10,
        ...p11, ...n11,
        ...p00, ...n00,
        ...p11, ...n11,
        ...p01, ...n01,
      );
    }
  }

  return uploadLitSlice(gl, new Float32Array(verts));
}

function uploadLitSlice(gl: WebGL2RenderingContext, data: Float32Array): MeshSlice {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  if (!vao || !vbo) {
    throw new Error('Failed to create gizmo VAO/VBO');
  }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.bindVertexArray(null);

  return {
    vao,
    vbo,
    vertexCount: data.length / 6,
  };
}

export class GizmoRenderer {
  private readonly program: WebGLProgram;
  private readonly modelLoc: WebGLUniformLocation | null;
  private readonly vpLoc: WebGLUniformLocation | null;
  private readonly colorLoc: WebGLUniformLocation | null;

  private readonly translateAxes: Record<'x' | 'y' | 'z', MeshSlice>;
  private readonly scaleAxes: Record<'x' | 'y' | 'z', MeshSlice>;
  private readonly rotateRings: Record<'x' | 'y' | 'z', MeshSlice>;
  private readonly centerBox: MeshSlice;
  private readonly modelScratch: Mat4 = mat4Create();

  constructor(gl: WebGL2RenderingContext) {
    this.program = createProgram(gl, GIZMO_VERTEX_SHADER, GIZMO_FRAGMENT_SHADER);
    this.modelLoc = gl.getUniformLocation(this.program, 'uModel');
    this.vpLoc = gl.getUniformLocation(this.program, 'uViewProjection');
    this.colorLoc = gl.getUniformLocation(this.program, 'uColor');

    this.translateAxes = {
      x: createCylinderAndConeBuffers(gl, 0.022, 0.78, 'cone', 'x'),
      y: createCylinderAndConeBuffers(gl, 0.022, 0.78, 'cone', 'y'),
      z: createCylinderAndConeBuffers(gl, 0.022, 0.78, 'cone', 'z'),
    };
    this.scaleAxes = {
      x: createCylinderAndConeBuffers(gl, 0.022, 0.78, 'box', 'x'),
      y: createCylinderAndConeBuffers(gl, 0.022, 0.78, 'box', 'y'),
      z: createCylinderAndConeBuffers(gl, 0.022, 0.78, 'box', 'z'),
    };
    this.rotateRings = {
      x: createRingTorusBuffer(gl, 'x'),
      y: createRingTorusBuffer(gl, 'y'),
      z: createRingTorusBuffer(gl, 'z'),
    };
    this.centerBox = createCenterBoxBuffer(gl, 0.095);
  }

  public render(
    gl: WebGL2RenderingContext,
    vpMatrix: Mat4,
    pivotWorld: Vec3,
    scale: number,
    mode: GizmoMode,
    activeAxis: GizmoAxis | null,
    basis: GizmoBasis = WORLD_GIZMO_BASIS,
  ): number {
    // Build oriented uniform-scale + translation matrix at pivotWorld
    const m = this.modelScratch;
    m[0] = basis.x.x * scale; m[1] = basis.x.y * scale; m[2] = basis.x.z * scale; m[3] = 0;
    m[4] = basis.y.x * scale; m[5] = basis.y.y * scale; m[6] = basis.y.z * scale; m[7] = 0;
    m[8] = basis.z.x * scale; m[9] = basis.z.y * scale; m[10] = basis.z.z * scale; m[11] = 0;
    m[12] = pivotWorld.x;
    m[13] = pivotWorld.y;
    m[14] = pivotWorld.z;
    m[15] = 1;

    // Clear depth buffer before drawing gizmo overlay so it stays visible in front of geometry
    // while still sorting cleanly against its own axes and cones.
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.vpLoc, false, vpMatrix);
    gl.uniformMatrix4fv(this.modelLoc, false, m);

    let draws = 0;

    const axisColors: Record<'x' | 'y' | 'z', [number, number, number]> = {
      x: [0.94, 0.30, 0.30],
      y: [0.28, 0.82, 0.42],
      z: [0.28, 0.56, 0.96],
    };

    const drawSlice = (slice: MeshSlice, r: number, g: number, b: number, highlight: boolean) => {
      if (highlight) {
        gl.uniform4f(this.colorLoc, 1.0, 0.78, 0.24, 1.0);
      } else {
        gl.uniform4f(this.colorLoc, r, g, b, 1.0);
      }
      gl.bindVertexArray(slice.vao);
      gl.drawArrays(gl.TRIANGLES, 0, slice.vertexCount);
      draws++;
    };

    const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];

    if (mode === 'translate') {
      for (const a of axes) {
        const c = axisColors[a];
        drawSlice(this.translateAxes[a], c[0], c[1], c[2], activeAxis === a);
      }
      drawSlice(this.centerBox, 0.88, 0.90, 0.94, activeAxis === 'center');
    } else if (mode === 'scale') {
      for (const a of axes) {
        const c = axisColors[a];
        drawSlice(this.scaleAxes[a], c[0], c[1], c[2], activeAxis === a);
      }
      drawSlice(this.centerBox, 0.88, 0.90, 0.94, activeAxis === 'center');
    } else {
      for (const a of axes) {
        const c = axisColors[a];
        drawSlice(this.rotateRings[a], c[0], c[1], c[2], activeAxis === a);
      }
    }

    gl.bindVertexArray(null);
    return draws;
  }

  public dispose(gl: WebGL2RenderingContext): void {
    const allSlices = [
      ...Object.values(this.translateAxes),
      ...Object.values(this.scaleAxes),
      ...Object.values(this.rotateRings),
      this.centerBox,
    ];
    for (const s of allSlices) {
      gl.deleteVertexArray(s.vao);
      gl.deleteBuffer(s.vbo);
    }
    gl.deleteProgram(this.program);
  }
}
