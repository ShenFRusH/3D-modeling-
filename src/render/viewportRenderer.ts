import type { EntityId } from '../core/id';
import { Frustum } from '../core/math/frustum';
import { mat3NormalFromMat4, mat4Create } from '../core/math/mat4';
import { getTextureShaderType } from '../core/scene/material';
import type { SceneGraph } from '../core/scene/sceneGraph';
import {
  computeSelectionWorldPivot,
  createSelectionState,
  type SelectionState,
} from '../core/selection/selection';
import {
  computeGizmoWorldSize,
  resolveGizmoBasis,
  type GizmoAxis,
  type GizmoMode,
  type TransformSpace,
} from '../core/tools/gizmoMath';
import {
  computeObjectWorldCenterAndRadius,
  createDefaultSectionPlane,
  isVec3AlmostEqual,
  type SectionPlaneState,
} from '../core/tools/sectionPlane';
import { OrbitCamera } from './camera';
import { GizmoRenderer } from './gizmoRenderer';
import { GlMeshBuffer } from './glMeshBuffer';
import { SectionPlaneRenderer } from './sectionPlaneRenderer';
import {
  BG_FRAGMENT_SHADER,
  BG_VERTEX_SHADER,
  GRID_FRAGMENT_SHADER,
  GRID_VERTEX_SHADER,
  SOLID_FRAGMENT_SHADER,
  SOLID_VERTEX_SHADER,
  WIRE_FRAGMENT_SHADER,
  WIRE_VERTEX_SHADER,
  createProgram,
} from './shaders';
import { SubElementRenderer } from './subElementRenderer';

/**
 * Pure WebGL 2.0 (OpenGL ES 3.0 / GLSL ES 3.00) viewport renderer.
 * Features:
 * - Separate rendering loop driven strictly on-demand (zero idle GPU burn)
 * - Software-GL detection (caps DPR to 1 on SwiftShader for responsive headless rendering)
 * - 6-plane Frustum culling via AABB
 * - VAO/VBO/EBO cache with dirty-range bufferSubData updates
 * - Anti-aliased infinite floor shader grid + RGB XYZ origin axes
 * - Studio 3-point lit Solid mode & crisp logical-edge Wireframe mode
 * - Sub-element selection overlays (vertices, edges, faces)
 * - 3D Transform Gizmos (translate, rotate, scale) rendered in a dedicated overlay pass
 */

export type ShadingMode = 'solid' | 'wireframe';

export interface RenderStats {
  fps: number;
  frameTimeMs: number;
  visibleObjects: number;
  culledObjects: number;
  totalTriangles: number;
  totalFaces: number;
  totalVertices: number;
  drawCalls: number;
  isSoftwareGl: boolean;
}

export interface ViewportOptions {
  shadingMode: ShadingMode;
  showGrid: boolean;
  gridStep: number;
  showAxes: boolean;
  selection: SelectionState;
  gizmoMode: GizmoMode;
  transformSpace: TransformSpace;
  gizmoSizeScale: number;
  activeGizmoAxis: GizmoAxis | null;
  moveWholeObject: boolean;
  sectionPlane: SectionPlaneState;
  activeSectionDrag: boolean;
  cameraLockedToObject: boolean;
}

export class ViewportRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly scene: SceneGraph;
  public readonly camera: OrbitCamera;
  public readonly isSoftwareGl: boolean;

  private readonly solidProgram: WebGLProgram;
  private readonly wireProgram: WebGLProgram;
  private readonly bgProgram: WebGLProgram;
  private readonly gridProgram: WebGLProgram;
  private readonly gizmoRenderer: GizmoRenderer;
  private readonly subElementRenderer: SubElementRenderer;
  private readonly sectionPlaneRenderer: SectionPlaneRenderer;

  private readonly bgVao: WebGLVertexArrayObject;
  private readonly axesVao: WebGLVertexArrayObject;
  private readonly axesVbo: WebGLBuffer;

  // Cached uniform locations (zero string lookups in render loop)
  private readonly solidLoc: {
    model: WebGLUniformLocation | null;
    vp: WebGLUniformLocation | null;
    normalMatrix: WebGLUniformLocation | null;
    baseColor: WebGLUniformLocation | null;
    cameraPos: WebGLUniformLocation | null;
    roughness: WebGLUniformLocation | null;
    metallic: WebGLUniformLocation | null;
    selected: WebGLUniformLocation | null;
    selectionTint: WebGLUniformLocation | null;
    textureType: WebGLUniformLocation | null;
    textureScale: WebGLUniformLocation | null;
    clipEnabled: WebGLUniformLocation | null;
    clipNormal: WebGLUniformLocation | null;
    clipOffset: WebGLUniformLocation | null;
  };
  private readonly wireLoc: {
    model: WebGLUniformLocation | null;
    vp: WebGLUniformLocation | null;
    color: WebGLUniformLocation | null;
    clipEnabled: WebGLUniformLocation | null;
    clipNormal: WebGLUniformLocation | null;
    clipOffset: WebGLUniformLocation | null;
  };
  private readonly gridLoc: {
    vp: WebGLUniformLocation | null;
    cameraPos: WebGLUniformLocation | null;
    showAxes: WebGLUniformLocation | null;
    gridStep: WebGLUniformLocation | null;
  };

  private readonly meshBuffers = new Map<EntityId, GlMeshBuffer>();
  private readonly frustum = new Frustum();
  private readonly normalMatrixScratch = new Float32Array(9);
  private readonly identityMatrix = mat4Create();

  private options: ViewportOptions = {
    shadingMode: 'solid',
    showGrid: true,
    gridStep: 1.0,
    showAxes: true,
    selection: createSelectionState(null),
    gizmoMode: 'translate',
    transformSpace: 'auto',
    gizmoSizeScale: 1.0,
    activeGizmoAxis: null,
    moveWholeObject: false,
    sectionPlane: createDefaultSectionPlane(),
    activeSectionDrag: false,
    cameraLockedToObject: false,
  };

  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;

  private rafId: number | null = null;
  private needsRender = true;
  private disposed = false;

  // Stats tracking
  private lastStatsEmit = 0;
  private frameCounter = 0;
  private fpsAccumStart = performance.now();
  private currentFps = 0;
  private lastFrameMs = 0;
  private onStats: ((stats: RenderStats) => void) | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    scene: SceneGraph,
    onStats?: (stats: RenderStats) => void,
  ) {
    this.canvas = canvas;
    this.scene = scene;
    this.camera = new OrbitCamera();
    this.onStats = onStats ?? null;

    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error('WebGL 2.0 не поддерживается этим браузером или устройством.');
    }
    this.gl = gl;

    // Detect software WebGL (SwiftShader/llvmpipe) to adapt DPR cleanly
    const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbgInfo
      ? String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    this.isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererStr);

    // Compile GLSL ES 3.00 programs
    this.solidProgram = createProgram(gl, SOLID_VERTEX_SHADER, SOLID_FRAGMENT_SHADER);
    this.wireProgram = createProgram(gl, WIRE_VERTEX_SHADER, WIRE_FRAGMENT_SHADER);
    this.bgProgram = createProgram(gl, BG_VERTEX_SHADER, BG_FRAGMENT_SHADER);
    this.gridProgram = createProgram(gl, GRID_VERTEX_SHADER, GRID_FRAGMENT_SHADER);
    this.gizmoRenderer = new GizmoRenderer(gl);
    this.subElementRenderer = new SubElementRenderer(gl);
    this.sectionPlaneRenderer = new SectionPlaneRenderer(gl);

    this.solidLoc = {
      model: gl.getUniformLocation(this.solidProgram, 'uModel'),
      vp: gl.getUniformLocation(this.solidProgram, 'uViewProjection'),
      normalMatrix: gl.getUniformLocation(this.solidProgram, 'uNormalMatrix'),
      baseColor: gl.getUniformLocation(this.solidProgram, 'uBaseColor'),
      cameraPos: gl.getUniformLocation(this.solidProgram, 'uCameraPos'),
      roughness: gl.getUniformLocation(this.solidProgram, 'uRoughness'),
      metallic: gl.getUniformLocation(this.solidProgram, 'uMetallic'),
      selected: gl.getUniformLocation(this.solidProgram, 'uSelected'),
      selectionTint: gl.getUniformLocation(this.solidProgram, 'uSelectionTint'),
      textureType: gl.getUniformLocation(this.solidProgram, 'uTextureType'),
      textureScale: gl.getUniformLocation(this.solidProgram, 'uTextureScale'),
      clipEnabled: gl.getUniformLocation(this.solidProgram, 'uClipEnabled'),
      clipNormal: gl.getUniformLocation(this.solidProgram, 'uClipNormal'),
      clipOffset: gl.getUniformLocation(this.solidProgram, 'uClipOffset'),
    };
    this.wireLoc = {
      model: gl.getUniformLocation(this.wireProgram, 'uModel'),
      vp: gl.getUniformLocation(this.wireProgram, 'uViewProjection'),
      color: gl.getUniformLocation(this.wireProgram, 'uColor'),
      clipEnabled: gl.getUniformLocation(this.wireProgram, 'uClipEnabled'),
      clipNormal: gl.getUniformLocation(this.wireProgram, 'uClipNormal'),
      clipOffset: gl.getUniformLocation(this.wireProgram, 'uClipOffset'),
    };
    this.gridLoc = {
      vp: gl.getUniformLocation(this.gridProgram, 'uViewProjection'),
      cameraPos: gl.getUniformLocation(this.gridProgram, 'uCameraPos'),
      showAxes: gl.getUniformLocation(this.gridProgram, 'uShowAxes'),
      gridStep: gl.getUniformLocation(this.gridProgram, 'uGridStep'),
    };

    // Full-screen triangle empty VAO for backdrop + infinite grid shader
    const bgVao = gl.createVertexArray();
    if (!bgVao) throw new Error('Failed to create backdrop VAO');
    this.bgVao = bgVao;

    // Origin XYZ axis line segments (Y axis clears default cube height cleanly)
    const axisData = new Float32Array([
      // X axis (red)
      0, 0.012, 0,  2.2, 0.012, 0,
      // Y axis (green)
      0, 0.0,   0,  0,   2.5,   0,
      // Z axis (blue)
      0, 0.012, 0,  0,   0.012, 2.2,
    ]);
    const axesVao = gl.createVertexArray();
    const axesVbo = gl.createBuffer();
    if (!axesVao || !axesVbo) throw new Error('Failed to create axes buffers');
    this.axesVao = axesVao;
    this.axesVbo = axesVbo;

    gl.bindVertexArray(this.axesVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.axesVbo);
    gl.bufferData(gl.ARRAY_BUFFER, axisData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);

    // Base WebGL state
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.11, 0.12, 0.14, 1.0);
  }

  public getViewportSize(): { width: number; height: number } {
    return { width: this.cssWidth, height: this.cssHeight };
  }

  public setOptions(next: Partial<ViewportOptions>): void {
    this.options = { ...this.options, ...next };
    this.requestRender();
  }

  public setStatsListener(listener: ((stats: RenderStats) => void) | null): void {
    this.onStats = listener;
  }

  public resize(cssWidth: number, cssHeight: number): void {
    if (this.disposed) return;
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(this.cssWidth * this.dpr));
    const height = Math.max(1, Math.floor(this.cssHeight * this.dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, width, height);
    this.camera.setAspect(width / height);
    this.requestRender();
  }

  public requestRender(): void {
    if (this.disposed) return;
    this.needsRender = true;
    if (this.rafId === null) {
      this.rafId = window.requestAnimationFrame(this.frameCallback);
    }
  }

  private readonly frameCallback = (now: number): void => {
    this.rafId = null;
    if (this.disposed) return;

    if (this.needsRender) {
      this.needsRender = false;
      const start = performance.now();
      const stats = this.renderScene();
      const end = performance.now();
      this.lastFrameMs = end - start;

      const frameGap = now - this.fpsAccumStart;
      if (frameGap > 260) {
        this.currentFps = Math.min(60, Math.round(1000 / Math.max(this.lastFrameMs, 16.6)));
        this.frameCounter = 0;
        this.fpsAccumStart = now;
      } else {
        this.frameCounter++;
        if (frameGap >= 200) {
          this.currentFps = Math.round((this.frameCounter * 1000) / frameGap);
          this.frameCounter = 0;
          this.fpsAccumStart = now;
        } else if (this.currentFps === 0) {
          this.currentFps = Math.min(60, Math.round(1000 / Math.max(this.lastFrameMs, 16.6)));
        }
      }

      if (this.onStats && (now - this.lastStatsEmit > 90 || this.frameCounter === 0)) {
        this.lastStatsEmit = now;
        stats.fps = this.currentFps;
        stats.frameTimeMs = Math.round(this.lastFrameMs * 10) / 10;
        this.onStats(stats);
      }
    }
  };

  private renderScene(): RenderStats {
    const gl = this.gl;
    this.scene.updateWorldMatrices();

    const selObjId = this.options.selection.selectedObjectId;
    if (this.options.cameraLockedToObject && selObjId !== null) {
      const targetObj = this.scene.getObject(selObjId);
      const centerInfo = computeObjectWorldCenterAndRadius(targetObj);
      if (centerInfo && !isVec3AlmostEqual(this.camera.target, centerInfo.center, 1e-4)) {
        this.camera.setTarget(centerInfo.center);
      }
    }

    this.camera.updateMatrices();
    this.frustum.setFromViewProjection(this.camera.viewProjectionMatrix);

    // View plane defines camera orientation only — never clip/hide geometry
    const clipOn = 0.0;
    const cnx = 0.0;
    const cny = 1.0;
    const cnz = 0.0;
    const cOff = 0.0;

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    let drawCalls = 0;

    // 1. Studio gradient sky backdrop (no depth write)
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.bgProgram);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls++;
    gl.depthMask(true);

    // 2. Render infinite anti-aliased floor grid BEFORE solid pass so solid planes cleanly occlude grid lines
    if (this.options.showGrid) {
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.useProgram(this.gridProgram);
      gl.uniformMatrix4fv(this.gridLoc.vp, false, this.camera.viewProjectionMatrix);
      gl.uniform3f(
        this.gridLoc.cameraPos,
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
      );
      gl.uniform1f(this.gridLoc.showAxes, this.options.showAxes ? 1.0 : 0.0);
      gl.uniform1f(this.gridLoc.gridStep, Math.max(0.001, this.options.gridStep));
      gl.bindVertexArray(this.bgVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawCalls++;
      gl.depthMask(true);
    }

    // 3. Collect live scene objects & sync VAO/VBO buffers
    const objects = this.scene.getAllObjects();
    const liveIds = new Set<EntityId>();
    let visibleObjects = 0;
    let culledObjects = 0;
    let totalTriangles = 0;
    let totalFaces = 0;
    let totalVertices = 0;

    const isWireOnly = this.options.shadingMode === 'wireframe';

    // 4. Solid pass (with frustum culling)
    if (!isWireOnly) {
      gl.enable(gl.CULL_FACE);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 1.0);
      gl.useProgram(this.solidProgram);
      gl.uniformMatrix4fv(this.solidLoc.vp, false, this.camera.viewProjectionMatrix);
      gl.uniform3f(
        this.solidLoc.cameraPos,
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
      );
      gl.uniform3f(this.solidLoc.selectionTint, 0.92, 0.50, 0.20);
      gl.uniform1f(this.solidLoc.clipEnabled, clipOn);
      gl.uniform3f(this.solidLoc.clipNormal, cnx, cny, cnz);
      gl.uniform1f(this.solidLoc.clipOffset, cOff);
    }

    const visibleList: Array<{
      objId: EntityId;
      model: Float32Array;
      buf: GlMeshBuffer;
      selected: boolean;
    }> = [];

    for (let i = 0; i < objects.length; i++) {
      const obj = objects[i];
      liveIds.add(obj.id);
      if (!obj.isEffectivelyVisible() || !obj.mesh) continue;

      let buf = this.meshBuffers.get(obj.id);
      if (!buf) {
        buf = new GlMeshBuffer(gl);
        this.meshBuffers.set(obj.id, buf);
      }
      if (!buf.sync(gl, obj)) continue;

      if (!this.frustum.intersectsAabb(obj.worldBounds)) {
        culledObjects++;
        continue;
      }

      visibleObjects++;
      totalTriangles += buf.triangleCount;
      totalFaces += buf.faceCount;
      totalVertices += obj.mesh.vertexCount;

      const selected =
        selObjId === obj.id || (selObjId !== null && obj.hasAncestor(selObjId));
      visibleList.push({ objId: obj.id, model: obj.transform.worldMatrix, buf, selected });

      if (!isWireOnly) {
        mat3NormalFromMat4(this.normalMatrixScratch, obj.transform.worldMatrix);
        gl.uniformMatrix4fv(this.solidLoc.model, false, obj.transform.worldMatrix);
        gl.uniformMatrix3fv(this.solidLoc.normalMatrix, false, this.normalMatrixScratch);
        const bc = obj.material.baseColor;
        gl.uniform3f(this.solidLoc.baseColor, bc[0], bc[1], bc[2]);
        gl.uniform1f(this.solidLoc.roughness, obj.material.roughness);
        gl.uniform1f(this.solidLoc.metallic, obj.material.metallic);
        gl.uniform1f(this.solidLoc.selected, selected ? 1.0 : 0.0);
        gl.uniform1i(this.solidLoc.textureType, getTextureShaderType(obj.material.texturePreset));
        gl.uniform1f(this.solidLoc.textureScale, Math.max(0.05, obj.material.textureScale));

        gl.bindVertexArray(buf.vaoSolid);
        gl.drawElements(gl.TRIANGLES, buf.triangleIndexCount, gl.UNSIGNED_INT, 0);
        drawCalls++;
      }
    }

    if (!isWireOnly) {
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // Cleanup GPU buffers for deleted objects
    for (const [id, buf] of this.meshBuffers) {
      if (!liveIds.has(id)) {
        buf.dispose(gl);
        this.meshBuffers.delete(id);
      }
    }

    // 5. Origin XYZ axes overlay
    if (this.options.showAxes) {
      gl.useProgram(this.wireProgram);
      gl.uniformMatrix4fv(this.wireLoc.vp, false, this.camera.viewProjectionMatrix);
      gl.uniformMatrix4fv(this.wireLoc.model, false, this.identityMatrix);
      gl.uniform1f(this.wireLoc.clipEnabled, 0.0);
      gl.uniform3f(this.wireLoc.clipNormal, 0, 1, 0);
      gl.uniform1f(this.wireLoc.clipOffset, 0);
      gl.bindVertexArray(this.axesVao);

      gl.uniform4f(this.wireLoc.color, 0.92, 0.32, 0.30, 0.95);
      gl.drawArrays(gl.LINES, 0, 2);
      gl.uniform4f(this.wireLoc.color, 0.36, 0.80, 0.42, 0.95);
      gl.drawArrays(gl.LINES, 2, 2);
      gl.uniform4f(this.wireLoc.color, 0.30, 0.58, 0.96, 0.95);
      gl.drawArrays(gl.LINES, 4, 2);
      drawCalls += 3;
    }

    // 6. Wireframe / selected outline pass
    const isSubElementMode = this.options.selection.mode !== 'object';
    if (visibleList.length > 0) {
      gl.useProgram(this.wireProgram);
      gl.uniformMatrix4fv(this.wireLoc.vp, false, this.camera.viewProjectionMatrix);
      gl.uniform1f(this.wireLoc.clipEnabled, clipOn);
      gl.uniform3f(this.wireLoc.clipNormal, cnx, cny, cnz);
      gl.uniform1f(this.wireLoc.clipOffset, cOff);

      for (let i = 0; i < visibleList.length; i++) {
        const item = visibleList[i];
        if (!isWireOnly && !item.selected) continue;

        gl.uniformMatrix4fv(this.wireLoc.model, false, item.model);
        if (item.selected) {
          const alpha = isWireOnly ? 1.0 : isSubElementMode ? 0.55 : 0.72;
          gl.uniform4f(this.wireLoc.color, 0.94, 0.53, 0.22, alpha);
        } else {
          gl.uniform4f(this.wireLoc.color, 0.76, 0.81, 0.88, 0.82);
        }
        gl.bindVertexArray(item.buf.vaoWire);
        gl.drawElements(gl.LINES, item.buf.edgeIndexCount, gl.UNSIGNED_INT, 0);
        drawCalls++;
      }
    }

    // 7. Sub-element selection overlays (vertices, edges, faces) on selected object
    const selectedObj = selObjId !== null ? this.scene.getObject(selObjId) : undefined;
    if (selectedObj && isSubElementMode) {
      drawCalls += this.subElementRenderer.render(
        gl,
        this.camera.viewProjectionMatrix,
        selectedObj,
        this.options.selection,
        this.dpr,
        null,
      );
    }

    // 7.5 Interactive section plane visual & normal drag handle
    if (this.options.sectionPlane.enabled && this.options.sectionPlane.showPlane) {
      drawCalls += this.sectionPlaneRenderer.render(
        gl,
        this.camera.viewProjectionMatrix,
        this.options.sectionPlane,
        this.options.activeSectionDrag,
        this.dpr,
      );
    }

    // 8. 3D Transform Gizmo overlay
    if (selectedObj && selectedObj.isEffectivelyVisible()) {
      const pivotWorld = computeSelectionWorldPivot(
        selectedObj.getEvaluatedMesh(),
        selectedObj.transform.worldMatrix,
        this.options.selection,
        this.options.moveWholeObject,
      );
      if (pivotWorld) {
        const gizmoScale = computeGizmoWorldSize(
          pivotWorld,
          this.camera.position,
          this.camera.fovYRadians,
          this.options.gizmoSizeScale,
        );
        const gizmoBasis = resolveGizmoBasis(
          this.options.transformSpace,
          this.options.gizmoMode,
          selectedObj.transform.worldMatrix,
        );
        drawCalls += this.gizmoRenderer.render(
          gl,
          this.camera.viewProjectionMatrix,
          pivotWorld,
          gizmoScale,
          this.options.gizmoMode,
          this.options.activeGizmoAxis,
          gizmoBasis,
        );
      }
    }

    gl.bindVertexArray(null);

    return {
      fps: this.currentFps,
      frameTimeMs: this.lastFrameMs,
      visibleObjects,
      culledObjects,
      totalTriangles,
      totalFaces,
      totalVertices,
      drawCalls,
      isSoftwareGl: this.isSoftwareGl,
    };
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const gl = this.gl;
    for (const buf of this.meshBuffers.values()) {
      buf.dispose(gl);
    }
    this.meshBuffers.clear();
    this.gizmoRenderer.dispose(gl);
    this.subElementRenderer.dispose(gl);
    this.sectionPlaneRenderer.dispose(gl);
    gl.deleteVertexArray(this.bgVao);
    gl.deleteVertexArray(this.axesVao);
    gl.deleteBuffer(this.axesVbo);
    gl.deleteProgram(this.solidProgram);
    gl.deleteProgram(this.wireProgram);
    gl.deleteProgram(this.bgProgram);
    gl.deleteProgram(this.gridProgram);
  }
}
