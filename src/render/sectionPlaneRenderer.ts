import { mat4Create, type Mat4 } from '../core/math/mat4';
import {
  computeSectionPlaneBasis,
  getEffectiveClipPlane,
  type SectionPlaneState,
} from '../core/tools/sectionPlane';
import {
  POINT_FRAGMENT_SHADER,
  POINT_VERTEX_SHADER,
  WIRE_FRAGMENT_SHADER,
  WIRE_VERTEX_SHADER,
  createProgram,
} from './shaders';

/**
 * Renders the visual CAD section plane quad, internal cross-grid, crisp frame,
 * and interactive normal-direction drag handle directly inside the 3D viewport.
 */

export class SectionPlaneRenderer {
  private readonly flatProgram: WebGLProgram;
  private readonly pointProgram: WebGLProgram;

  private readonly flatLoc: {
    model: WebGLUniformLocation | null;
    vp: WebGLUniformLocation | null;
    color: WebGLUniformLocation | null;
    clipEnabled: WebGLUniformLocation | null;
    clipNormal: WebGLUniformLocation | null;
    clipOffset: WebGLUniformLocation | null;
  };
  private readonly pointLoc: {
    model: WebGLUniformLocation | null;
    vp: WebGLUniformLocation | null;
    pointSize: WebGLUniformLocation | null;
    color: WebGLUniformLocation | null;
    borderColor: WebGLUniformLocation | null;
    clipEnabled: WebGLUniformLocation | null;
    clipNormal: WebGLUniformLocation | null;
    clipOffset: WebGLUniformLocation | null;
  };

  private readonly quadVao: WebGLVertexArrayObject;
  private readonly quadVbo: WebGLBuffer;
  private readonly linesVao: WebGLVertexArrayObject;
  private readonly linesVbo: WebGLBuffer;
  private readonly borderVao: WebGLVertexArrayObject;
  private readonly borderVbo: WebGLBuffer;
  private readonly handleLineVao: WebGLVertexArrayObject;
  private readonly handleLineVbo: WebGLBuffer;
  private readonly handlePtsVao: WebGLVertexArrayObject;
  private readonly handlePtsVbo: WebGLBuffer;

  private readonly identity = mat4Create();

  constructor(gl: WebGL2RenderingContext) {
    this.flatProgram = createProgram(gl, WIRE_VERTEX_SHADER, WIRE_FRAGMENT_SHADER);
    this.pointProgram = createProgram(gl, POINT_VERTEX_SHADER, POINT_FRAGMENT_SHADER);

    this.flatLoc = {
      model: gl.getUniformLocation(this.flatProgram, 'uModel'),
      vp: gl.getUniformLocation(this.flatProgram, 'uViewProjection'),
      color: gl.getUniformLocation(this.flatProgram, 'uColor'),
      clipEnabled: gl.getUniformLocation(this.flatProgram, 'uClipEnabled'),
      clipNormal: gl.getUniformLocation(this.flatProgram, 'uClipNormal'),
      clipOffset: gl.getUniformLocation(this.flatProgram, 'uClipOffset'),
    };
    this.pointLoc = {
      model: gl.getUniformLocation(this.pointProgram, 'uModel'),
      vp: gl.getUniformLocation(this.pointProgram, 'uViewProjection'),
      pointSize: gl.getUniformLocation(this.pointProgram, 'uPointSize'),
      color: gl.getUniformLocation(this.pointProgram, 'uColor'),
      borderColor: gl.getUniformLocation(this.pointProgram, 'uBorderColor'),
      clipEnabled: gl.getUniformLocation(this.pointProgram, 'uClipEnabled'),
      clipNormal: gl.getUniformLocation(this.pointProgram, 'uClipNormal'),
      clipOffset: gl.getUniformLocation(this.pointProgram, 'uClipOffset'),
    };

    const makeStream = (): [WebGLVertexArrayObject, WebGLBuffer] => {
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      if (!vao || !vbo) throw new Error('Failed to create section plane buffers');
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      gl.bindVertexArray(null);
      return [vao, vbo];
    };

    [this.quadVao, this.quadVbo] = makeStream();
    [this.linesVao, this.linesVbo] = makeStream();
    [this.borderVao, this.borderVbo] = makeStream();
    [this.handleLineVao, this.handleLineVbo] = makeStream();
    [this.handlePtsVao, this.handlePtsVbo] = makeStream();
  }

  public render(
    gl: WebGL2RenderingContext,
    vpMatrix: Mat4,
    state: SectionPlaneState,
    activeDrag: boolean,
    dpr: number,
  ): number {
    if (!state.enabled || !state.showPlane) return 0;
    const eff = getEffectiveClipPlane(state);
    if (!eff) return 0;

    const { u, v, n } = computeSectionPlaneBasis(eff.normal);
    const p = state.point;
    const s = Math.max(0.8, state.size);

    const pt = (su: number, sv: number, sn = 0): [number, number, number] => [
      p.x + u.x * su + v.x * sv + n.x * sn,
      p.y + u.y * su + v.y * sv + n.y * sn,
      p.z + u.z * su + v.z * sv + n.z * sn,
    ];

    const c0 = pt(-s, -s);
    const c1 = pt(s, -s);
    const c2 = pt(s, s);
    const c3 = pt(-s, s);

    // Translucent quad
    const quadData = new Float32Array([
      ...c0, ...c1, ...c2,
      ...c0, ...c2, ...c3,
    ]);

    // Border frame
    const borderData = new Float32Array([
      ...c0, ...c1,
      ...c1, ...c2,
      ...c2, ...c3,
      ...c3, ...c0,
    ]);

    // Internal hatch grid lines (4 divisions per side)
    const gridVerts: number[] = [];
    const divs = 4;
    for (let i = -divs + 1; i < divs; i++) {
      const k = (i / divs) * s;
      gridVerts.push(...pt(k, -s), ...pt(k, s));
      gridVerts.push(...pt(-s, k), ...pt(s, k));
    }
    const gridData = new Float32Array(gridVerts);

    // Normal handle shaft + arrowhead fins pointing toward clipped side
    const handleLen = 1.25;
    const tip = pt(0, 0, handleLen);
    const headBase = handleLen - 0.28;
    const headW = 0.14;
    const handleLineData = new Float32Array([
      p.x, p.y, p.z, ...tip,
      ...tip, ...pt(headW, 0, headBase),
      ...tip, ...pt(-headW, 0, headBase),
      ...tip, ...pt(0, headW, headBase),
      ...tip, ...pt(0, -headW, headBase),
    ]);

    const handlePtsData = new Float32Array([
      p.x, p.y, p.z,
      ...tip,
    ]);

    gl.useProgram(this.flatProgram);
    gl.uniformMatrix4fv(this.flatLoc.vp, false, vpMatrix);
    gl.uniformMatrix4fv(this.flatLoc.model, false, this.identity);
    gl.uniform1f(this.flatLoc.clipEnabled, 0.0);
    gl.uniform3f(this.flatLoc.clipNormal, 0, 1, 0);
    gl.uniform1f(this.flatLoc.clipOffset, 0);

    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);

    // 1. Translucent plane sheet
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, quadData, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.quadVao);
    if (activeDrag) {
      gl.uniform4f(this.flatLoc.color, 0.98, 0.62, 0.22, 0.22);
    } else {
      gl.uniform4f(this.flatLoc.color, 0.22, 0.74, 0.96, 0.14);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // 2. Internal plane grid
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linesVbo);
    gl.bufferData(gl.ARRAY_BUFFER, gridData, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.linesVao);
    gl.uniform4f(
      this.flatLoc.color,
      activeDrag ? 0.98 : 0.32,
      activeDrag ? 0.70 : 0.80,
      activeDrag ? 0.32 : 0.98,
      0.34,
    );
    gl.drawArrays(gl.LINES, 0, gridData.length / 3);

    // 3. Outer frame border
    gl.bindBuffer(gl.ARRAY_BUFFER, this.borderVbo);
    gl.bufferData(gl.ARRAY_BUFFER, borderData, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.borderVao);
    gl.uniform4f(
      this.flatLoc.color,
      activeDrag ? 1.0 : 0.30,
      activeDrag ? 0.66 : 0.82,
      activeDrag ? 0.20 : 1.0,
      0.95,
    );
    gl.drawArrays(gl.LINES, 0, 8);

    // 4. Normal drag handle overlay (drawn above geometry so always grabbable)
    gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.handleLineVbo);
    gl.bufferData(gl.ARRAY_BUFFER, handleLineData, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.handleLineVao);
    gl.uniform4f(
      this.flatLoc.color,
      activeDrag ? 1.0 : 0.96,
      activeDrag ? 0.72 : 0.56,
      activeDrag ? 0.24 : 0.18,
      1.0,
    );
    gl.drawArrays(gl.LINES, 0, handleLineData.length / 3);

    gl.useProgram(this.pointProgram);
    gl.uniformMatrix4fv(this.pointLoc.vp, false, vpMatrix);
    gl.uniformMatrix4fv(this.pointLoc.model, false, this.identity);
    gl.uniform1f(this.pointLoc.clipEnabled, 0.0);
    gl.uniform3f(this.pointLoc.clipNormal, 0, 1, 0);
    gl.uniform1f(this.pointLoc.clipOffset, 0);
    gl.uniform1f(this.pointLoc.pointSize, (activeDrag ? 15.0 : 12.5) * dpr);
    gl.uniform4f(
      this.pointLoc.color,
      activeDrag ? 1.0 : 0.96,
      activeDrag ? 0.72 : 0.52,
      activeDrag ? 0.22 : 0.16,
      1.0,
    );
    gl.uniform4f(this.pointLoc.borderColor, 0.08, 0.09, 0.12, 1.0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.handlePtsVbo);
    gl.bufferData(gl.ARRAY_BUFFER, handlePtsData, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.handlePtsVao);
    gl.drawArrays(gl.POINTS, 0, 2);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.bindVertexArray(null);
    return 5;
  }

  public dispose(gl: WebGL2RenderingContext): void {
    gl.deleteVertexArray(this.quadVao);
    gl.deleteBuffer(this.quadVbo);
    gl.deleteVertexArray(this.linesVao);
    gl.deleteBuffer(this.linesVbo);
    gl.deleteVertexArray(this.borderVao);
    gl.deleteBuffer(this.borderVbo);
    gl.deleteVertexArray(this.handleLineVao);
    gl.deleteBuffer(this.handleLineVbo);
    gl.deleteVertexArray(this.handlePtsVao);
    gl.deleteBuffer(this.handlePtsVbo);
    gl.deleteProgram(this.flatProgram);
    gl.deleteProgram(this.pointProgram);
  }
}
