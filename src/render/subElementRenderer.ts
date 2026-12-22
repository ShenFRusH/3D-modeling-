import type { Mat4 } from '../core/math/mat4';
import type { HalfEdgeMesh } from '../core/mesh/halfEdge';
import type { SceneObject } from '../core/scene/sceneObject';
import type { SelectionState } from '../core/selection/selection';
import type { ClipPlaneUniform } from '../core/tools/sectionPlane';
import {
  POINT_FRAGMENT_SHADER,
  POINT_VERTEX_SHADER,
  WIRE_FRAGMENT_SHADER,
  WIRE_VERTEX_SHADER,
  createProgram,
} from './shaders';

/**
 * Renders sub-element selection highlights on the active SceneObject:
 * - Vertex mode: all vertices as crisp circular dots, selected vertices in bright orange
 * - Edge mode: selected edges highlighted cleanly in bright orange
 * - Face mode: selected polygon faces shaded with a translucent orange overlay + highlighted borders
 */

export class SubElementRenderer {
  private readonly pointProgram: WebGLProgram;
  private readonly flatProgram: WebGLProgram;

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
  private readonly flatLoc: {
    model: WebGLUniformLocation | null;
    vp: WebGLUniformLocation | null;
    color: WebGLUniformLocation | null;
    clipEnabled: WebGLUniformLocation | null;
    clipNormal: WebGLUniformLocation | null;
    clipOffset: WebGLUniformLocation | null;
  };

  private readonly vaoUnselectedPts: WebGLVertexArrayObject;
  private readonly vboUnselectedPts: WebGLBuffer;
  private readonly vaoSelectedPts: WebGLVertexArrayObject;
  private readonly vboSelectedPts: WebGLBuffer;

  private readonly vaoSelectedEdges: WebGLVertexArrayObject;
  private readonly vboSelectedEdges: WebGLBuffer;

  private readonly vaoSelectedFaces: WebGLVertexArrayObject;
  private readonly vboSelectedFaces: WebGLBuffer;

  private unselectedPtCount = 0;
  private selectedPtCount = 0;
  private selectedEdgeVertCount = 0;
  private selectedFaceVertCount = 0;

  private cachedKey = '';

  constructor(gl: WebGL2RenderingContext) {
    this.pointProgram = createProgram(gl, POINT_VERTEX_SHADER, POINT_FRAGMENT_SHADER);
    this.flatProgram = createProgram(gl, WIRE_VERTEX_SHADER, WIRE_FRAGMENT_SHADER);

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
    this.flatLoc = {
      model: gl.getUniformLocation(this.flatProgram, 'uModel'),
      vp: gl.getUniformLocation(this.flatProgram, 'uViewProjection'),
      color: gl.getUniformLocation(this.flatProgram, 'uColor'),
      clipEnabled: gl.getUniformLocation(this.flatProgram, 'uClipEnabled'),
      clipNormal: gl.getUniformLocation(this.flatProgram, 'uClipNormal'),
      clipOffset: gl.getUniformLocation(this.flatProgram, 'uClipOffset'),
    };

    const makePosStream = (): [WebGLVertexArrayObject, WebGLBuffer] => {
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      if (!vao || !vbo) throw new Error('Failed to create sub-element highlight buffers');
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      gl.bindVertexArray(null);
      return [vao, vbo];
    };

    [this.vaoUnselectedPts, this.vboUnselectedPts] = makePosStream();
    [this.vaoSelectedPts, this.vboSelectedPts] = makePosStream();
    [this.vaoSelectedEdges, this.vboSelectedEdges] = makePosStream();
    [this.vaoSelectedFaces, this.vboSelectedFaces] = makePosStream();
  }

  public render(
    gl: WebGL2RenderingContext,
    vpMatrix: Mat4,
    obj: SceneObject,
    selection: SelectionState,
    dpr: number,
    clipPlane: ClipPlaneUniform | null = null,
  ): number {
    const mesh = obj.getEvaluatedMesh();
    if (!mesh || !obj.visible || selection.mode === 'object') {
      return 0;
    }

    this.syncIfNeeded(gl, obj, mesh, selection);

    const clipOn = clipPlane ? 1.0 : 0.0;
    const cnx = clipPlane ? clipPlane.normal.x : 0.0;
    const cny = clipPlane ? clipPlane.normal.y : 1.0;
    const cnz = clipPlane ? clipPlane.normal.z : 0.0;
    const cOff = clipPlane ? clipPlane.offset : 0.0;

    let draws = 0;

    if (selection.mode === 'face' && (this.selectedFaceVertCount > 0 || this.selectedEdgeVertCount > 0)) {
      gl.useProgram(this.flatProgram);
      gl.uniformMatrix4fv(this.flatLoc.vp, false, vpMatrix);
      gl.uniformMatrix4fv(this.flatLoc.model, false, obj.transform.worldMatrix);
      gl.uniform1f(this.flatLoc.clipEnabled, clipOn);
      gl.uniform3f(this.flatLoc.clipNormal, cnx, cny, cnz);
      gl.uniform1f(this.flatLoc.clipOffset, cOff);

      if (this.selectedFaceVertCount > 0) {
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-1.5, -1.5);
        gl.uniform4f(this.flatLoc.color, 0.96, 0.54, 0.22, 0.36);
        gl.bindVertexArray(this.vaoSelectedFaces);
        gl.drawArrays(gl.TRIANGLES, 0, this.selectedFaceVertCount);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        draws++;
      }

      if (this.selectedEdgeVertCount > 0) {
        gl.depthFunc(gl.LEQUAL);
        gl.uniform4f(this.flatLoc.color, 1.0, 0.68, 0.26, 0.98);
        gl.bindVertexArray(this.vaoSelectedEdges);
        gl.drawArrays(gl.LINES, 0, this.selectedEdgeVertCount);
        draws++;
      }
    }

    if (selection.mode === 'edge' && this.selectedEdgeVertCount > 0) {
      gl.useProgram(this.flatProgram);
      gl.uniformMatrix4fv(this.flatLoc.vp, false, vpMatrix);
      gl.uniformMatrix4fv(this.flatLoc.model, false, obj.transform.worldMatrix);
      gl.uniform1f(this.flatLoc.clipEnabled, clipOn);
      gl.uniform3f(this.flatLoc.clipNormal, cnx, cny, cnz);
      gl.uniform1f(this.flatLoc.clipOffset, cOff);
      gl.uniform4f(this.flatLoc.color, 0.22, 0.56, 1.0, 1.0);
      gl.bindVertexArray(this.vaoSelectedEdges);
      gl.drawArrays(gl.LINES, 0, this.selectedEdgeVertCount);
      draws++;
    }

    if (selection.mode === 'vertex') {
      gl.useProgram(this.pointProgram);
      gl.uniformMatrix4fv(this.pointLoc.vp, false, vpMatrix);
      gl.uniformMatrix4fv(this.pointLoc.model, false, obj.transform.worldMatrix);
      gl.uniform1f(this.pointLoc.clipEnabled, clipOn);
      gl.uniform3f(this.pointLoc.clipNormal, cnx, cny, cnz);
      gl.uniform1f(this.pointLoc.clipOffset, cOff);

      if (this.unselectedPtCount > 0) {
        gl.uniform1f(this.pointLoc.pointSize, 7.5 * dpr);
        gl.uniform4f(this.pointLoc.color, 0.72, 0.77, 0.85, 0.95);
        gl.uniform4f(this.pointLoc.borderColor, 0.14, 0.16, 0.20, 1.0);
        gl.bindVertexArray(this.vaoUnselectedPts);
        gl.drawArrays(gl.POINTS, 0, this.unselectedPtCount);
        draws++;
      }

      if (this.selectedPtCount > 0) {
        gl.uniform1f(this.pointLoc.pointSize, 11.5 * dpr);
        gl.uniform4f(this.pointLoc.color, 0.18, 0.88, 0.44, 1.0);
        gl.uniform4f(this.pointLoc.borderColor, 0.85, 1.0, 0.90, 1.0);
        gl.bindVertexArray(this.vaoSelectedPts);
        gl.drawArrays(gl.POINTS, 0, this.selectedPtCount);
        draws++;
      }
    }

    gl.bindVertexArray(null);
    return draws;
  }

  private syncIfNeeded(
    gl: WebGL2RenderingContext,
    obj: SceneObject,
    mesh: HalfEdgeMesh,
    selection: SelectionState,
  ): void {
    const selKey =
      selection.mode === 'vertex'
        ? Array.from(selection.selectedVertexIds).join(',')
        : selection.mode === 'edge'
          ? Array.from(selection.selectedEdgeIds).join(',')
          : Array.from(selection.selectedFaceIds).join(',');

    const key = `${obj.id}:${mesh.dirty.version}:${selection.mode}:${selKey}`;
    if (key === this.cachedKey) return;
    this.cachedKey = key;

    if (selection.mode === 'vertex') {
      const unsel: number[] = [];
      const sel: number[] = [];
      for (const v of mesh.vertices.values()) {
        if (selection.selectedVertexIds.has(v.id)) {
          sel.push(v.x, v.y, v.z);
        } else {
          unsel.push(v.x, v.y, v.z);
        }
      }
      this.unselectedPtCount = unsel.length / 3;
      this.selectedPtCount = sel.length / 3;

      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboUnselectedPts);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(unsel), gl.DYNAMIC_DRAW);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboSelectedPts);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sel), gl.DYNAMIC_DRAW);
      return;
    }

    if (selection.mode === 'edge') {
      const edgeCoords: number[] = [];
      for (const eid of selection.selectedEdgeIds) {
        const edge = mesh.edges.get(eid);
        if (!edge) continue;
        const he = mesh.halfEdges.get(edge.halfEdgeId);
        if (!he) continue;
        const va = mesh.vertices.get(he.originVertexId);
        const vb = mesh.vertices.get(he.targetVertexId);
        if (!va || !vb) continue;
        edgeCoords.push(va.x, va.y, va.z, vb.x, vb.y, vb.z);
      }
      this.selectedEdgeVertCount = edgeCoords.length / 3;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboSelectedEdges);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(edgeCoords), gl.DYNAMIC_DRAW);
      return;
    }

    if (selection.mode === 'face') {
      const data = obj.getRenderData();
      const faceCoords: number[] = [];
      const borderCoords: number[] = [];

      if (data && selection.selectedFaceIds.size > 0) {
        const triCount = data.triangleCount;
        for (let t = 0; t < triCount; t++) {
          const fid = data.triangleFaceIds[t];
          if (!selection.selectedFaceIds.has(fid)) continue;
          const i0 = data.triangleIndices[t * 3] * 6;
          const i1 = data.triangleIndices[t * 3 + 1] * 6;
          const i2 = data.triangleIndices[t * 3 + 2] * 6;
          faceCoords.push(
            data.vertices[i0], data.vertices[i0 + 1], data.vertices[i0 + 2],
            data.vertices[i1], data.vertices[i1 + 1], data.vertices[i1 + 2],
            data.vertices[i2], data.vertices[i2 + 1], data.vertices[i2 + 2],
          );
        }

        for (const fid of selection.selectedFaceIds) {
          const verts = mesh.getFaceVertices(fid);
          for (let i = 0; i < verts.length; i++) {
            const va = verts[i];
            const vb = verts[(i + 1) % verts.length];
            borderCoords.push(va.x, va.y, va.z, vb.x, vb.y, vb.z);
          }
        }
      }

      this.selectedFaceVertCount = faceCoords.length / 3;
      this.selectedEdgeVertCount = borderCoords.length / 3;

      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboSelectedFaces);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(faceCoords), gl.DYNAMIC_DRAW);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.vboSelectedEdges);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(borderCoords), gl.DYNAMIC_DRAW);
    }
  }

  public dispose(gl: WebGL2RenderingContext): void {
    gl.deleteVertexArray(this.vaoUnselectedPts);
    gl.deleteBuffer(this.vboUnselectedPts);
    gl.deleteVertexArray(this.vaoSelectedPts);
    gl.deleteBuffer(this.vboSelectedPts);
    gl.deleteVertexArray(this.vaoSelectedEdges);
    gl.deleteBuffer(this.vboSelectedEdges);
    gl.deleteVertexArray(this.vaoSelectedFaces);
    gl.deleteBuffer(this.vboSelectedFaces);
    gl.deleteProgram(this.pointProgram);
    gl.deleteProgram(this.flatProgram);
  }
}
