import type { RenderMeshData } from '../core/mesh/triangulate';
import type { SceneObject } from '../core/scene/sceneObject';

/**
 * Manages GPU VAO, VBO, and EBO buffers for a single SceneObject.
 * Supports partial attribute range updates via gl.bufferSubData when vertex positions
 * change without altering topology (prepared for sculpting & vertex editing in Stages 3 & 7).
 */

const FLOATS_PER_VERTEX = 6; // [px, py, pz, nx, ny, nz]
const STRIDE_BYTES = FLOATS_PER_VERTEX * 4;

export class GlMeshBuffer {
  public readonly vaoSolid: WebGLVertexArrayObject;
  public readonly vaoWire: WebGLVertexArrayObject;
  public readonly vbo: WebGLBuffer;
  public readonly eboTriangles: WebGLBuffer;
  public readonly eboEdges: WebGLBuffer;

  public triangleIndexCount = 0;
  public edgeIndexCount = 0;
  public triangleCount = 0;
  public faceCount = 0;

  private uploadedVersion = -1;
  private allocatedVertexBytes = 0;
  private allocatedTriBytes = 0;
  private allocatedEdgeBytes = 0;

  constructor(gl: WebGL2RenderingContext) {
    const vaoSolid = gl.createVertexArray();
    const vaoWire = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const eboTriangles = gl.createBuffer();
    const eboEdges = gl.createBuffer();

    if (!vaoSolid || !vaoWire || !vbo || !eboTriangles || !eboEdges) {
      throw new Error('Failed to allocate WebGL2 buffers/VAOs');
    }

    this.vaoSolid = vaoSolid;
    this.vaoWire = vaoWire;
    this.vbo = vbo;
    this.eboTriangles = eboTriangles;
    this.eboEdges = eboEdges;

    // Configure Solid VAO (position @ 0, normal @ 1)
    gl.bindVertexArray(this.vaoSolid);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE_BYTES, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE_BYTES, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.eboTriangles);

    // Configure Wireframe VAO (position @ 0, logical polygon edges)
    gl.bindVertexArray(this.vaoWire);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE_BYTES, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.eboEdges);

    gl.bindVertexArray(null);
  }

  public sync(gl: WebGL2RenderingContext, obj: SceneObject): boolean {
    const mesh = obj.getEvaluatedMesh();
    if (!mesh) return false;

    const currentVersion = mesh.dirty.version;
    if (this.uploadedVersion === currentVersion) {
      return true;
    }

    const data: RenderMeshData | null = obj.getRenderData();
    if (!data) return false;

    const dirtyVertexRange = mesh.dirty.consumeVertexRange();

    if (mesh.dirty.topologyDirty || mesh.dirty.fullAttributesDirty || this.uploadedVersion === -1) {
      this.uploadFull(gl, data);
    } else if (dirtyVertexRange) {
      this.uploadVertexSubRange(gl, data.vertices, dirtyVertexRange.start, dirtyVertexRange.end);
    } else {
      this.uploadFull(gl, data);
    }

    mesh.dirty.clearAll();
    this.uploadedVersion = currentVersion;
    this.triangleIndexCount = data.triangleIndices.length;
    this.edgeIndexCount = data.edgeIndices.length;
    this.triangleCount = data.triangleCount;
    this.faceCount = data.faceCount;
    return true;
  }

  private uploadFull(gl: WebGL2RenderingContext, data: RenderMeshData): void {
    // VBO
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (data.vertices.byteLength <= this.allocatedVertexBytes && this.allocatedVertexBytes > 0) {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.vertices);
    } else {
      gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.DYNAMIC_DRAW);
      this.allocatedVertexBytes = data.vertices.byteLength;
    }

    // Triangle EBO
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.eboTriangles);
    if (
      data.triangleIndices.byteLength <= this.allocatedTriBytes &&
      this.allocatedTriBytes > 0
    ) {
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, data.triangleIndices);
    } else {
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.triangleIndices, gl.STATIC_DRAW);
      this.allocatedTriBytes = data.triangleIndices.byteLength;
    }

    // Logical polygon edges EBO
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.eboEdges);
    if (data.edgeIndices.byteLength <= this.allocatedEdgeBytes && this.allocatedEdgeBytes > 0) {
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, data.edgeIndices);
    } else {
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.edgeIndices, gl.STATIC_DRAW);
      this.allocatedEdgeBytes = data.edgeIndices.byteLength;
    }
  }

  private uploadVertexSubRange(
    gl: WebGL2RenderingContext,
    vertices: Float32Array,
    startVertex: number,
    endVertex: number,
  ): void {
    const startFloat = Math.max(0, startVertex * FLOATS_PER_VERTEX);
    const endFloat = Math.min(vertices.length, endVertex * FLOATS_PER_VERTEX);
    if (endFloat <= startFloat) return;

    const slice = vertices.subarray(startFloat, endFloat);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, startFloat * 4, slice);
  }

  public dispose(gl: WebGL2RenderingContext): void {
    gl.deleteVertexArray(this.vaoSolid);
    gl.deleteVertexArray(this.vaoWire);
    gl.deleteBuffer(this.vbo);
    gl.deleteBuffer(this.eboTriangles);
    gl.deleteBuffer(this.eboEdges);
  }
}
