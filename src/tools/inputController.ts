import type { EntityId } from '../core/id';
import {
  composeAxisRotationEuler,
  mat4Copy,
  mat4Create,
  mat4FromAxisAngle,
  mat4Invert,
  mat4TransformPoint,
  type Mat4,
} from '../core/math/mat4';
import { vec3, vec3Dot, vec3Normalize, type Vec3 } from '../core/math/vec3';
import type { SceneGraph } from '../core/scene/sceneGraph';
import {
  computeSelectionLocalPivot,
  computeSelectionWorldPivot,
  getSelectedMeshVertexIds,
  type SelectionState,
} from '../core/selection/selection';
import {
  pickElementsInBox,
  pickMeshElement,
  pickSceneObject,
  screenPointToWorldRay,
  type BoxSelectionResult,
  type ElementPickResult,
} from '../core/spatial/picking';
import {
  closestParameterOnAxis,
  computeGizmoWorldSize,
  computeScreenRotationTangent,
  computeSignedAngleDelta,
  extractBasisFromWorldMatrix,
  getGizmoAxisVector,
  hitTestGizmo,
  intersectRayPlane,
  projectWorldPoint,
  resolveGizmoBasis,
  resolveTransformSpace,
  type GizmoAxis,
  type GizmoBasis,
  type GizmoMode,
  type ResolvedTransformSpace,
  type TransformSpace,
} from '../core/tools/gizmoMath';
import {
  computeAxisConstrainedSnapDelta,
  findGeometrySnapTarget,
  snapAngleDeltaRadians,
  snapScalarToStep,
  snapScaleFactor,
  snapVec3ToGrid,
  type SnapPointResult,
  type SnapSettings,
} from '../core/tools/snapping';
import {
  computeObjectWorldCenterAndRadius,
  createSectionPlaneFromScreenLine,
  detectTwoFingerViewSwipe,
  getEffectiveClipPlane,
  hitTestSectionPlaneHandle,
  shouldAllowTwoFingerViewSwipe,
  shouldSingleDragPanInView,
  type CameraProjectionMode,
  type CameraViewPreset,
  type SectionPlaneState,
} from '../core/tools/sectionPlane';
import type { OrbitCamera } from '../render/camera';
import type { TransformSnapshot } from '../core/command/transformCommands';

/**
 * Unified multi-touch & pointer gesture controller for Stage 2:
 * - Gizmo handle drag (Translate / Rotate / Scale) in Auto / Local / World space
 * - Tap/click picking (Object, Vertex, Edge, Face)
 * - 1-finger / LMB orbit, 2-finger / RMB / Shift+LMB pan, Pinch / Wheel zoom
 */

interface ActivePointer {
  id: number;
  x: number;
  y: number;
  button: number;
  pointerType: string;
}

interface GizmoDragSession {
  axis: GizmoAxis;
  mode: GizmoMode;
  resolvedSpace: ResolvedTransformSpace;
  basis: GizmoBasis;
  objectBasisAtStart: GizmoBasis;
  worldMatrixAtStart: Mat4;
  invWorldMatrixAtStart: Mat4;
  hasInvWorldMatrix: boolean;
  objectId: EntityId;
  isSubElement: boolean;
  pivotWorld: Vec3;
  gizmoScale: number;
  startScreenX: number;
  startScreenY: number;
  startAxisParam: number | null;
  startPlanePoint: Vec3 | null;
  planeNormal: Vec3;
  useScreenTangentRotation: boolean;
  screenTangent: { tx: number; ty: number };
  lastAngleDelta: number;
  beforeTransform: TransformSnapshot | null;
  beforeVertices: Map<EntityId, Vec3> | null;
  localPivot: Vec3;
  hasMoved: boolean;
}

export interface BoxSelectOverlayState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  crossing: boolean;
}

export interface SectionLineOverlayState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

export interface ViewportInputCallbacks {
  getSelection: () => SelectionState;
  getGizmoMode: () => GizmoMode;
  getTransformSpace: () => TransformSpace;
  getGizmoSizeScale: () => number;
  getCameraSensitivity: () => number;
  getSnapSettings: () => SnapSettings;
  getSectionPlane: () => SectionPlaneState;
  getActiveView: () => CameraViewPreset | 'section' | null;
  getProjectionMode: () => CameraProjectionMode;
  isCameraLockedToObject: () => boolean;
  isMultiSelectActive: () => boolean;
  isMoveWholeObject: () => boolean;
  onActiveGizmoAxisChange: (axis: GizmoAxis | null) => void;
  onSnapIndicatorChange: (indicator: SnapPointResult | null) => void;
  onSectionPlaneChange: (next: SectionPlaneState) => void;
  onSectionDragActiveChange: (active: boolean) => void;
  onSectionLineOverlayChange: (line: SectionLineOverlayState | null) => void;
  onCycleViewPreset: (direction: 'next' | 'prev') => void;
  onPickObject: (objectId: EntityId | null) => void;
  onPickElement: (pick: ElementPickResult | null, additive: boolean) => void;
  onBoxSelectChange: (box: BoxSelectOverlayState | null) => void;
  onBoxSelectCommit: (result: BoxSelectionResult, additive: boolean) => void;
  onCommitObjectTransform: (
    objectId: EntityId,
    before: TransformSnapshot,
    after: TransformSnapshot,
    mode: GizmoMode,
  ) => void;
  onCommitVerticesTransform: (
    objectId: EntityId,
    before: Map<EntityId, Vec3>,
    after: Map<EntityId, Vec3>,
    mode: GizmoMode,
  ) => void;
  onRenderNeeded: () => void;
}

const TAP_MAX_DIST_PX = 6;
const DOUBLE_TAP_MAX_DELAY_MS = 450;
const DOUBLE_TAP_MAX_DIST_PX = 28;
const BOX_SELECT_DRAG_THRESHOLD_PX = 5;

export class ViewportInputController {
  private readonly element: HTMLElement;
  private readonly scene: SceneGraph;
  private readonly camera: OrbitCamera;
  private readonly callbacks: ViewportInputCallbacks;

  private readonly pointers = new Map<number, ActivePointer>();
  private lastPinchDistance = 0;
  private lastTwoFingerCenterX = 0;
  private lastTwoFingerCenterY = 0;
  private twoFingerStartCenterX = 0;
  private twoFingerStartCenterY = 0;
  private twoFingerStartPinchDist = 0;
  private twoFingerSwipeTriggered = false;

  private tapCandidate: {
    pointerId: number;
    startX: number;
    startY: number;
    button: number;
    pointerType: string;
    moved: boolean;
    fromDoubleTap: boolean;
  } | null = null;

  private lastTapUp: {
    time: number;
    x: number;
    y: number;
  } | null = null;

  private boxSelectSession: {
    pointerId: number;
    startLocalX: number;
    startLocalY: number;
    startClientX: number;
    startClientY: number;
    currentLocalX: number;
    currentLocalY: number;
    active: boolean;
    additive: boolean;
  } | null = null;

  private gizmoDrag: GizmoDragSession | null = null;
  private sectionHandleDrag: {
    pointerId: number;
    startPoint: Vec3;
    normal: Vec3;
    startAxisParam: number;
    baseState: SectionPlaneState;
  } | null = null;
  private sectionDrawSession: {
    pointerId: number;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    active: boolean;
  } | null = null;
  private readonly invModelScratch = mat4Create();
  private readonly rotMatScratch = mat4Create();

  constructor(
    element: HTMLElement,
    scene: SceneGraph,
    camera: OrbitCamera,
    callbacks: ViewportInputCallbacks,
  ) {
    this.element = element;
    this.scene = scene;
    this.camera = camera;
    this.callbacks = callbacks;

    this.element.addEventListener('pointerdown', this.handlePointerDown);
    this.element.addEventListener('pointermove', this.handlePointerMove);
    this.element.addEventListener('pointerup', this.handlePointerUp);
    this.element.addEventListener('pointercancel', this.handlePointerUp);
    this.element.addEventListener('wheel', this.handleWheel, { passive: false });
    this.element.addEventListener('contextmenu', this.handleContextMenu);
  }

  private readonly handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private getLocalPointerCoords(e: PointerEvent): { x: number; y: number; width: number; height: number } {
    const rect = this.element.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      width: Math.max(rect.width, 1),
      height: Math.max(rect.height, 1),
    };
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    try {
      this.element.setPointerCapture(e.pointerId);
    } catch {
      // Ignore inactive or synthetic pointer IDs
    }
    this.pointers.set(e.pointerId, {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      button: e.button,
      pointerType: e.pointerType,
    });

    if (this.pointers.size >= 2) {
      // Multi-touch cancels single-tap, box-select & active gizmo drag cleanly
      this.tapCandidate = null;
      this.lastTapUp = null;
      if (this.boxSelectSession) {
        if (this.boxSelectSession.active) {
          this.callbacks.onBoxSelectChange(null);
        }
        this.boxSelectSession = null;
      }
      if (this.gizmoDrag) {
        this.cancelGizmoDrag();
      }
      if (this.sectionHandleDrag) {
        this.sectionHandleDrag = null;
        this.callbacks.onSectionDragActiveChange(false);
      }
      if (this.sectionDrawSession) {
        this.sectionDrawSession = null;
        this.callbacks.onSectionLineOverlayChange(null);
      }
      this.syncTwoFingerBaseline();
      return;
    }

    const coords = this.getLocalPointerCoords(e);

    // Double-tap + hold-drag triggers AutoCAD-style Box Selection (right->left Crossing / left->right Window)
    if (e.button === 0 && this.lastTapUp) {
      const now = performance.now();
      const dt = now - this.lastTapUp.time;
      const dist = Math.hypot(e.clientX - this.lastTapUp.x, e.clientY - this.lastTapUp.y);
      if (dt <= DOUBLE_TAP_MAX_DELAY_MS && dist <= DOUBLE_TAP_MAX_DIST_PX) {
        this.lastTapUp = null;
        this.boxSelectSession = {
          pointerId: e.pointerId,
          startLocalX: coords.x,
          startLocalY: coords.y,
          startClientX: e.clientX,
          startClientY: e.clientY,
          currentLocalX: coords.x,
          currentLocalY: coords.y,
          active: false,
          additive: this.callbacks.isMultiSelectActive(),
        };
        this.tapCandidate = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          button: e.button,
          pointerType: e.pointerType,
          moved: false,
          fromDoubleTap: true,
        };
        return;
      }
      this.lastTapUp = null;
    }

    // Graphical Section Line drawing mode takes priority on primary pointer
    const sectionState = this.callbacks.getSectionPlane();
    if (e.button === 0 && sectionState.drawMode) {
      this.tapCandidate = null;
      this.lastTapUp = null;
      this.sectionDrawSession = {
        pointerId: e.pointerId,
        startX: coords.x,
        startY: coords.y,
        currentX: coords.x,
        currentY: coords.y,
        active: false,
      };
      this.callbacks.onSectionLineOverlayChange({
        startX: coords.x,
        startY: coords.y,
        currentX: coords.x,
        currentY: coords.y,
      });
      return;
    }

    // Check active section plane drag handle before gizmo drag
    if (e.button === 0 && sectionState.enabled && sectionState.showPlane) {
      this.camera.updateMatrices();
      if (
        hitTestSectionPlaneHandle(
          coords.x,
          coords.y,
          sectionState,
          this.camera.viewProjectionMatrix,
          coords.width,
          coords.height,
        )
      ) {
        const eff = getEffectiveClipPlane(sectionState);
        if (eff) {
          const ray = screenPointToWorldRay(
            coords.x,
            coords.y,
            coords.width,
            coords.height,
            this.camera.viewProjectionMatrix,
          );
          const startParam = closestParameterOnAxis(sectionState.point, eff.normal, ray);
          if (startParam !== null) {
            this.sectionHandleDrag = {
              pointerId: e.pointerId,
              startPoint: { ...sectionState.point },
              normal: eff.normal,
              startAxisParam: startParam,
              baseState: sectionState,
            };
            this.callbacks.onSectionDragActiveChange(true);
            this.tapCandidate = null;
            return;
          }
        }
      }
    }

    // Check Gizmo hit first on primary pointer
    if (e.button === 0) {
      const started = this.tryStartGizmoDrag(coords.x, coords.y, coords.width, coords.height);
      if (started) {
        this.tapCandidate = null;
        return;
      }
    }

    this.tapCandidate = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      button: e.button,
      pointerType: e.pointerType,
      moved: false,
      fromDoubleTap: false,
    };
  };

  private tryStartGizmoDrag(
    screenX: number,
    screenY: number,
    width: number,
    height: number,
  ): boolean {
    const selection = this.callbacks.getSelection();
    if (selection.selectedObjectId === null) return false;

    const obj = this.scene.getObject(selection.selectedObjectId);
    if (!obj || !obj.isEffectivelyVisible()) return false;

    this.scene.updateWorldMatrices();
    this.camera.updateMatrices();

    const moveWholeObject = this.callbacks.isMoveWholeObject();
    const mesh = obj.getEvaluatedMesh();
    const pivotWorld = computeSelectionWorldPivot(
      mesh,
      obj.transform.worldMatrix,
      selection,
      moveWholeObject,
    );
    if (!pivotWorld) return false;

    const gizmoMode = this.callbacks.getGizmoMode();
    const transformSpace = this.callbacks.getTransformSpace();
    const resolvedSpace = resolveTransformSpace(transformSpace, gizmoMode);
    const basis = resolveGizmoBasis(transformSpace, gizmoMode, obj.transform.worldMatrix);
    const objectBasisAtStart = extractBasisFromWorldMatrix(obj.transform.worldMatrix);

    const gizmoScale = computeGizmoWorldSize(
      pivotWorld,
      this.camera.position,
      this.camera.fovYRadians,
      this.callbacks.getGizmoSizeScale(),
    );

    const hitAxis = hitTestGizmo(
      screenX,
      screenY,
      pivotWorld,
      gizmoScale,
      gizmoMode,
      this.camera.viewProjectionMatrix,
      width,
      height,
      24,
      basis,
    );
    if (!hitAxis) return false;

    const worldRay = screenPointToWorldRay(
      screenX,
      screenY,
      width,
      height,
      this.camera.viewProjectionMatrix,
    );

    const camForward = vec3(
      this.camera.target.x - this.camera.position.x,
      this.camera.target.y - this.camera.position.y,
      this.camera.target.z - this.camera.position.z,
    );
    vec3Normalize(camForward, camForward);

    let startAxisParam: number | null = null;
    let startPlanePoint: Vec3 | null = null;
    const planeNormal =
      hitAxis === 'center' ? camForward : getGizmoAxisVector(hitAxis, basis);

    let useScreenTangentRotation = false;
    let screenTangent = { tx: 1, ty: 0 };

    if (hitAxis !== 'center' && (gizmoMode === 'translate' || gizmoMode === 'scale')) {
      startAxisParam = closestParameterOnAxis(
        pivotWorld,
        getGizmoAxisVector(hitAxis, basis),
        worldRay,
      );
    } else {
      startPlanePoint = intersectRayPlane(worldRay, pivotWorld, planeNormal);
      if (gizmoMode === 'rotate' && hitAxis !== 'center') {
        const viewDot = Math.abs(vec3Dot(camForward, planeNormal));
        if (viewDot < 0.22 || !startPlanePoint) {
          useScreenTangentRotation = true;
          const grabPoint =
            startPlanePoint ?? {
              x: pivotWorld.x + (hitAxis === 'x' ? basis.y.x : basis.x.x) * gizmoScale * 0.88,
              y: pivotWorld.y + (hitAxis === 'x' ? basis.y.y : basis.x.y) * gizmoScale * 0.88,
              z: pivotWorld.z + (hitAxis === 'x' ? basis.y.z : basis.x.z) * gizmoScale * 0.88,
            };
          screenTangent = computeScreenRotationTangent(
            pivotWorld,
            planeNormal,
            grabPoint,
            this.camera.viewProjectionMatrix,
            width,
            height,
          );
        }
      }
    }

    const isSubElement = selection.mode !== 'object' && !moveWholeObject;
    let beforeTransform: TransformSnapshot | null = null;
    let beforeVertices: Map<EntityId, Vec3> | null = null;
    let localPivot = vec3(0, 0, 0);

    if (isSubElement && mesh) {
      const vids = getSelectedMeshVertexIds(mesh, selection);
      if (vids.length === 0) return false;
      beforeVertices = new Map();
      for (const vid of vids) {
        const v = mesh.vertices.get(vid);
        if (v) beforeVertices.set(vid, { x: v.x, y: v.y, z: v.z });
      }
      localPivot = computeSelectionLocalPivot(mesh, selection) ?? vec3(0, 0, 0);
    } else {
      beforeTransform = {
        position: { ...obj.transform.position },
        rotation: { ...obj.transform.rotation },
        scale: { ...obj.transform.scale },
      };
    }

    const worldMatrixAtStart = mat4Copy(mat4Create(), obj.transform.worldMatrix);
    const invWorldMatrixAtStart = mat4Create();
    const hasInvWorldMatrix = mat4Invert(invWorldMatrixAtStart, worldMatrixAtStart);

    this.gizmoDrag = {
      axis: hitAxis,
      mode: gizmoMode,
      resolvedSpace,
      basis,
      objectBasisAtStart,
      worldMatrixAtStart,
      invWorldMatrixAtStart,
      hasInvWorldMatrix,
      objectId: obj.id,
      isSubElement,
      pivotWorld,
      gizmoScale,
      startScreenX: screenX,
      startScreenY: screenY,
      startAxisParam,
      startPlanePoint,
      planeNormal,
      useScreenTangentRotation,
      screenTangent,
      lastAngleDelta: 0,
      beforeTransform,
      beforeVertices,
      localPivot,
      hasMoved: false,
    };

    this.callbacks.onActiveGizmoAxisChange(hitAxis);
    return true;
  }

  private readonly handlePointerMove = (e: PointerEvent): void => {
    // Hover highlight for mouse/stylus over gizmo handles when no pointer is pressed
    if (this.pointers.size === 0 && e.pointerType !== 'touch') {
      this.updateGizmoHover(e);
      return;
    }

    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;

    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;

    if (this.boxSelectSession && this.boxSelectSession.pointerId === e.pointerId && this.pointers.size === 1) {
      const totalDist = Math.hypot(
        e.clientX - this.boxSelectSession.startClientX,
        e.clientY - this.boxSelectSession.startClientY,
      );
      if (!this.boxSelectSession.active && totalDist > BOX_SELECT_DRAG_THRESHOLD_PX) {
        this.boxSelectSession.active = true;
        this.tapCandidate = null;
      }
      if (this.boxSelectSession.active) {
        const coords = this.getLocalPointerCoords(e);
        this.boxSelectSession.currentLocalX = coords.x;
        this.boxSelectSession.currentLocalY = coords.y;
        this.callbacks.onBoxSelectChange({
          startX: this.boxSelectSession.startLocalX,
          startY: this.boxSelectSession.startLocalY,
          currentX: coords.x,
          currentY: coords.y,
          crossing: coords.x < this.boxSelectSession.startLocalX,
        });
      }
      return;
    }

    if (this.sectionDrawSession && this.sectionDrawSession.pointerId === e.pointerId && this.pointers.size === 1) {
      const coords = this.getLocalPointerCoords(e);
      const dist = Math.hypot(
        coords.x - this.sectionDrawSession.startX,
        coords.y - this.sectionDrawSession.startY,
      );
      if (dist > 6) {
        this.sectionDrawSession.active = true;
      }
      this.sectionDrawSession.currentX = coords.x;
      this.sectionDrawSession.currentY = coords.y;
      this.callbacks.onSectionLineOverlayChange({
        startX: this.sectionDrawSession.startX,
        startY: this.sectionDrawSession.startY,
        currentX: coords.x,
        currentY: coords.y,
      });
      return;
    }

    if (this.sectionHandleDrag && this.sectionHandleDrag.pointerId === e.pointerId && this.pointers.size === 1) {
      const coords = this.getLocalPointerCoords(e);
      this.camera.updateMatrices();
      const ray = screenPointToWorldRay(
        coords.x,
        coords.y,
        coords.width,
        coords.height,
        this.camera.viewProjectionMatrix,
      );
      const curParam = closestParameterOnAxis(
        this.sectionHandleDrag.startPoint,
        this.sectionHandleDrag.normal,
        ray,
      );
      if (curParam !== null) {
        const delta = curParam - this.sectionHandleDrag.startAxisParam;
        const base = this.sectionHandleDrag.baseState;
        const n = this.sectionHandleDrag.normal;
        this.callbacks.onSectionPlaneChange({
          ...base,
          point: {
            x: this.sectionHandleDrag.startPoint.x + n.x * delta,
            y: this.sectionHandleDrag.startPoint.y + n.y * delta,
            z: this.sectionHandleDrag.startPoint.z + n.z * delta,
          },
        });
      }
      return;
    }

    if (this.gizmoDrag && this.pointers.size === 1) {
      const coords = this.getLocalPointerCoords(e);
      this.updateGizmoDrag(coords.x, coords.y, coords.width, coords.height);
      return;
    }

    if (this.tapCandidate && this.tapCandidate.pointerId === e.pointerId) {
      const totalDist = Math.hypot(
        e.clientX - this.tapCandidate.startX,
        e.clientY - this.tapCandidate.startY,
      );
      if (totalDist > TAP_MAX_DIST_PX) {
        this.tapCandidate.moved = true;
      } else if (this.pointers.size === 1) {
        // Still inside tap slop threshold — don't jitter camera
        return;
      }
    }

    if (this.pointers.size >= 2) {
      const [p1, p2] = Array.from(this.pointers.values());
      const centerX = (p1.x + p2.x) * 0.5;
      const centerY = (p1.y + p2.y) * 0.5;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);

      if (this.twoFingerSwipeTriggered) {
        this.lastTwoFingerCenterX = centerX;
        this.lastTwoFingerCenterY = centerY;
        this.lastPinchDistance = dist;
        return;
      }

      const canSwipeViews = shouldAllowTwoFingerViewSwipe(
        this.callbacks.getActiveView(),
        this.callbacks.getProjectionMode(),
      );
      if (canSwipeViews) {
        const swipeDir = detectTwoFingerViewSwipe(
          this.twoFingerStartCenterX,
          this.twoFingerStartCenterY,
          centerX,
          centerY,
          this.twoFingerStartPinchDist,
          dist,
        );
        if (swipeDir) {
          this.twoFingerSwipeTriggered = true;
          this.callbacks.onCycleViewPreset(swipeDir);
          this.lastTwoFingerCenterX = centerX;
          this.lastTwoFingerCenterY = centerY;
          this.lastPinchDistance = dist;
          return;
        }
      }

      if (this.lastPinchDistance > 1) {
        const panDx = centerX - this.lastTwoFingerCenterX;
        const panDy = centerY - this.lastTwoFingerCenterY;
        const sens = this.callbacks.getCameraSensitivity();
        if (
          !this.callbacks.isCameraLockedToObject() &&
          (Math.abs(panDx) > 0.01 || Math.abs(panDy) > 0.01)
        ) {
          this.camera.pan(panDx * sens, panDy * sens);
        }

        const scaleFactor = this.lastPinchDistance / Math.max(dist, 1);
        if (Math.abs(scaleFactor - 1) > 0.001) {
          this.camera.zoomByFactor(scaleFactor);
        }
        this.callbacks.onRenderNeeded();
      }

      this.lastTwoFingerCenterX = centerX;
      this.lastTwoFingerCenterY = centerY;
      this.lastPinchDistance = dist;
      return;
    }

    const isPanMouse =
      prev.pointerType !== 'touch' && (prev.button === 1 || prev.button === 2);
    const isOrthoPanView = shouldSingleDragPanInView(
      this.callbacks.getActiveView(),
      this.callbacks.getProjectionMode(),
    );

    const sens = this.callbacks.getCameraSensitivity();
    if (isPanMouse || isOrthoPanView) {
      if (!this.callbacks.isCameraLockedToObject()) {
        this.camera.pan(dx * sens, dy * sens);
      }
    } else {
      this.camera.orbit(dx, dy, 0.0065 * sens);
    }
    this.callbacks.onRenderNeeded();
  };

  private updateGizmoHover(e: PointerEvent): void {
    const selection = this.callbacks.getSelection();
    if (selection.selectedObjectId === null) {
      this.callbacks.onActiveGizmoAxisChange(null);
      return;
    }
    const obj = this.scene.getObject(selection.selectedObjectId);
    if (!obj || !obj.isEffectivelyVisible()) {
      this.callbacks.onActiveGizmoAxisChange(null);
      return;
    }
    const coords = this.getLocalPointerCoords(e);
    const pivotWorld = computeSelectionWorldPivot(
      obj.getEvaluatedMesh(),
      obj.transform.worldMatrix,
      selection,
      this.callbacks.isMoveWholeObject(),
    );
    if (!pivotWorld) {
      this.callbacks.onActiveGizmoAxisChange(null);
      return;
    }
    const gizmoMode = this.callbacks.getGizmoMode();
    const gizmoScale = computeGizmoWorldSize(
      pivotWorld,
      this.camera.position,
      this.camera.fovYRadians,
      this.callbacks.getGizmoSizeScale(),
    );
    const basis = resolveGizmoBasis(
      this.callbacks.getTransformSpace(),
      gizmoMode,
      obj.transform.worldMatrix,
    );
    const hitAxis = hitTestGizmo(
      coords.x,
      coords.y,
      pivotWorld,
      gizmoScale,
      gizmoMode,
      this.camera.viewProjectionMatrix,
      coords.width,
      coords.height,
      20,
      basis,
    );
    this.callbacks.onActiveGizmoAxisChange(hitAxis);
  }

  private computeDragAngleDelta(
    drag: GizmoDragSession,
    axisDir: Vec3,
    worldRay: ReturnType<typeof screenPointToWorldRay>,
    screenX: number,
    screenY: number,
  ): number {
    if (drag.useScreenTangentRotation) {
      const dx = screenX - drag.startScreenX;
      const dy = screenY - drag.startScreenY;
      drag.lastAngleDelta = (dx * drag.screenTangent.tx + dy * drag.screenTangent.ty) * 0.014;
      return drag.lastAngleDelta;
    }

    const curPt = intersectRayPlane(worldRay, drag.pivotWorld, drag.planeNormal);
    if (curPt && drag.startPlanePoint) {
      drag.lastAngleDelta = computeSignedAngleDelta(
        drag.pivotWorld,
        axisDir,
        drag.startPlanePoint,
        curPt,
      );
    }
    return drag.lastAngleDelta;
  }

  private updateGizmoDrag(
    screenX: number,
    screenY: number,
    width: number,
    height: number,
  ): void {
    const drag = this.gizmoDrag;
    if (!drag) return;
    const obj = this.scene.getObject(drag.objectId);
    if (!obj) return;

    this.camera.updateMatrices();
    const worldRay = screenPointToWorldRay(
      screenX,
      screenY,
      width,
      height,
      this.camera.viewProjectionMatrix,
    );

    const snap = this.callbacks.getSnapSettings();
    const snapActive = snap.enabled;
    let snapIndicator: SnapPointResult | null = null;

    drag.hasMoved = true;

    if (!drag.isSubElement && drag.beforeTransform) {
      const b = drag.beforeTransform;

      if (drag.mode === 'translate') {
        let worldDelta: Vec3 | null = null;

        if (snapActive) {
          const geomSnap = findGeometrySnapTarget({
            scene: this.scene,
            types: snap.types,
            screenX,
            screenY,
            viewportWidth: width,
            viewportHeight: height,
            viewProjectionMatrix: this.camera.viewProjectionMatrix,
            cameraPosition: this.camera.position,
            excludeObjectId: drag.objectId,
          });
          if (geomSnap) {
            snapIndicator = geomSnap;
            const axisDir =
              drag.axis === 'center' ? null : getGizmoAxisVector(drag.axis, drag.basis);
            worldDelta = computeAxisConstrainedSnapDelta(
              drag.pivotWorld,
              geomSnap.worldPoint,
              axisDir,
            );
          }
        }

        if (!worldDelta) {
          if (drag.axis === 'center') {
            const curPt = intersectRayPlane(worldRay, drag.pivotWorld, drag.planeNormal);
            if (curPt && drag.startPlanePoint) {
              const rawWorld: Vec3 = {
                x: drag.pivotWorld.x + (curPt.x - drag.startPlanePoint.x),
                y: drag.pivotWorld.y + (curPt.y - drag.startPlanePoint.y),
                z: drag.pivotWorld.z + (curPt.z - drag.startPlanePoint.z),
              };
              const targetWorld =
                snapActive && snap.types.grid ? snapVec3ToGrid(rawWorld, snap.gridStep) : rawWorld;
              worldDelta = {
                x: targetWorld.x - drag.pivotWorld.x,
                y: targetWorld.y - drag.pivotWorld.y,
                z: targetWorld.z - drag.pivotWorld.z,
              };
              if (snapActive && snap.types.grid) {
                const proj = projectWorldPoint(
                  targetWorld,
                  this.camera.viewProjectionMatrix,
                  width,
                  height,
                );
                if (proj.visible) {
                  snapIndicator = {
                    worldPoint: targetWorld,
                    kind: 'grid',
                    label: 'Сетка',
                    screenX: proj.x,
                    screenY: proj.y,
                    targetObjectId: null,
                  };
                }
              }
            }
          } else {
            const axisDir = getGizmoAxisVector(drag.axis, drag.basis);
            const curParam = closestParameterOnAxis(drag.pivotWorld, axisDir, worldRay);
            if (curParam !== null && drag.startAxisParam !== null) {
              let delta = curParam - drag.startAxisParam;
              if (snapActive && snap.types.grid) {
                if (drag.resolvedSpace === 'world') {
                  const snappedCoord = snapScalarToStep(
                    drag.pivotWorld[drag.axis] + delta,
                    snap.gridStep,
                  );
                  delta = snappedCoord - drag.pivotWorld[drag.axis];
                } else {
                  delta = snapScalarToStep(delta, snap.gridStep);
                }
                const targetWorld: Vec3 = {
                  x: drag.pivotWorld.x + axisDir.x * delta,
                  y: drag.pivotWorld.y + axisDir.y * delta,
                  z: drag.pivotWorld.z + axisDir.z * delta,
                };
                const proj = projectWorldPoint(
                  targetWorld,
                  this.camera.viewProjectionMatrix,
                  width,
                  height,
                );
                if (proj.visible) {
                  snapIndicator = {
                    worldPoint: targetWorld,
                    kind: 'grid',
                    label: 'Сетка',
                    screenX: proj.x,
                    screenY: proj.y,
                    targetObjectId: null,
                  };
                }
              }
              worldDelta = {
                x: axisDir.x * delta,
                y: axisDir.y * delta,
                z: axisDir.z * delta,
              };
            }
          }
        }

        if (worldDelta) {
          let localDelta = worldDelta;
          if (obj.parent && mat4Invert(this.invModelScratch, obj.parent.transform.worldMatrix)) {
            const p0 = mat4TransformPoint(vec3(), this.invModelScratch, drag.pivotWorld);
            const p1 = mat4TransformPoint(vec3(), this.invModelScratch, {
              x: drag.pivotWorld.x + worldDelta.x,
              y: drag.pivotWorld.y + worldDelta.y,
              z: drag.pivotWorld.z + worldDelta.z,
            });
            localDelta = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z };
          }
          obj.transform.setPosition(
            b.position.x + localDelta.x,
            b.position.y + localDelta.y,
            b.position.z + localDelta.z,
          );
        }
      } else if (drag.mode === 'rotate' && drag.axis !== 'center') {
        const axisDir = getGizmoAxisVector(drag.axis, drag.basis);
        let angleDelta = this.computeDragAngleDelta(drag, axisDir, worldRay, screenX, screenY);
        if (snapActive) {
          angleDelta = snapAngleDeltaRadians(angleDelta, snap.angleStepDeg);
        }

        // If object has a rotated parent, map world axisDir into parent local space
        let rotationAxis = axisDir;
        if (obj.parent && mat4Invert(this.invModelScratch, obj.parent.transform.worldMatrix)) {
          const o = mat4TransformPoint(vec3(), this.invModelScratch, vec3(0, 0, 0));
          const p = mat4TransformPoint(vec3(), this.invModelScratch, axisDir);
          rotationAxis = vec3Normalize(vec3(), vec3(p.x - o.x, p.y - o.y, p.z - o.z));
        }

        const nextEuler = composeAxisRotationEuler(b.rotation, rotationAxis, angleDelta);
        obj.transform.setRotation(nextEuler.x, nextEuler.y, nextEuler.z);
      } else if (drag.mode === 'scale') {
        if (drag.axis === 'center') {
          let factor = Math.max(0.05, 1 + (drag.startScreenY - screenY) / 140);
          if (snapActive) {
            factor = Math.max(0.05, snapScalarToStep(factor, snap.scaleStep));
          }
          obj.transform.setScale(b.scale.x * factor, b.scale.y * factor, b.scale.z * factor);
        } else {
          const axisDir = getGizmoAxisVector(drag.axis, drag.basis);
          const curParam = closestParameterOnAxis(drag.pivotWorld, axisDir, worldRay);
          if (curParam !== null && drag.startAxisParam !== null) {
            const rawFactor = Math.max(
              0.05,
              1 + (curParam - drag.startAxisParam) / Math.max(drag.gizmoScale, 0.2),
            );
            const factor = snapActive
              ? snapScaleFactor(b.scale[drag.axis], rawFactor, snap.scaleStep)
              : rawFactor;
            if (drag.resolvedSpace === 'local') {
              obj.transform.setScale(
                drag.axis === 'x' ? b.scale.x * factor : b.scale.x,
                drag.axis === 'y' ? b.scale.y * factor : b.scale.y,
                drag.axis === 'z' ? b.scale.z * factor : b.scale.z,
              );
            } else {
              // World-mode object scale: project world axis onto object's local basis (shear-free TRS)
              const ob = drag.objectBasisAtStart;
              const wx = Math.abs(vec3Dot(axisDir, ob.x));
              const wy = Math.abs(vec3Dot(axisDir, ob.y));
              const wz = Math.abs(vec3Dot(axisDir, ob.z));
              obj.transform.setScale(
                Math.max(0.05, b.scale.x * (1 + (factor - 1) * wx)),
                Math.max(0.05, b.scale.y * (1 + (factor - 1) * wy)),
                Math.max(0.05, b.scale.z * (1 + (factor - 1) * wz)),
              );
            }
          }
        }
      }

      this.callbacks.onSnapIndicatorChange(snapIndicator);
      this.scene.updateWorldMatrices();
      this.callbacks.onRenderNeeded();
      return;
    }

    // Sub-element vertex deformation using active coordinate basis (World or Local)
    if (drag.isSubElement && drag.beforeVertices && obj.mesh) {
      const nextPositions = new Map<EntityId, Vec3>();

      if (drag.mode === 'translate') {
        let worldDelta = vec3(0, 0, 0);
        let snappedToGeom = false;

        if (snapActive) {
          const excludedVerts = new Set<EntityId>(drag.beforeVertices.keys());
          const geomSnap = findGeometrySnapTarget({
            scene: this.scene,
            types: snap.types,
            screenX,
            screenY,
            viewportWidth: width,
            viewportHeight: height,
            viewProjectionMatrix: this.camera.viewProjectionMatrix,
            cameraPosition: this.camera.position,
            activeObjectId: drag.objectId,
            excludedVertexIds: excludedVerts,
          });
          if (geomSnap) {
            snappedToGeom = true;
            snapIndicator = geomSnap;
            const axisDir =
              drag.axis === 'center' ? null : getGizmoAxisVector(drag.axis, drag.basis);
            worldDelta = computeAxisConstrainedSnapDelta(
              drag.pivotWorld,
              geomSnap.worldPoint,
              axisDir,
            );
          }
        }

        if (!snappedToGeom) {
          if (drag.axis === 'center') {
            const curPt = intersectRayPlane(worldRay, drag.pivotWorld, drag.planeNormal);
            if (curPt && drag.startPlanePoint) {
              const rawWorld: Vec3 = {
                x: drag.pivotWorld.x + (curPt.x - drag.startPlanePoint.x),
                y: drag.pivotWorld.y + (curPt.y - drag.startPlanePoint.y),
                z: drag.pivotWorld.z + (curPt.z - drag.startPlanePoint.z),
              };
              const targetWorld =
                snapActive && snap.types.grid ? snapVec3ToGrid(rawWorld, snap.gridStep) : rawWorld;
              worldDelta = {
                x: targetWorld.x - drag.pivotWorld.x,
                y: targetWorld.y - drag.pivotWorld.y,
                z: targetWorld.z - drag.pivotWorld.z,
              };
              if (snapActive && snap.types.grid) {
                const proj = projectWorldPoint(
                  targetWorld,
                  this.camera.viewProjectionMatrix,
                  width,
                  height,
                );
                if (proj.visible) {
                  snapIndicator = {
                    worldPoint: targetWorld,
                    kind: 'grid',
                    label: 'Сетка',
                    screenX: proj.x,
                    screenY: proj.y,
                    targetObjectId: null,
                  };
                }
              }
            }
          } else {
            const axisDir = getGizmoAxisVector(drag.axis, drag.basis);
            const curParam = closestParameterOnAxis(drag.pivotWorld, axisDir, worldRay);
            if (curParam !== null && drag.startAxisParam !== null) {
              let delta = curParam - drag.startAxisParam;
              if (snapActive && snap.types.grid) {
                if (drag.resolvedSpace === 'world') {
                  const snappedCoord = snapScalarToStep(
                    drag.pivotWorld[drag.axis] + delta,
                    snap.gridStep,
                  );
                  delta = snappedCoord - drag.pivotWorld[drag.axis];
                } else {
                  delta = snapScalarToStep(delta, snap.gridStep);
                }
                const targetWorld: Vec3 = {
                  x: drag.pivotWorld.x + axisDir.x * delta,
                  y: drag.pivotWorld.y + axisDir.y * delta,
                  z: drag.pivotWorld.z + axisDir.z * delta,
                };
                const proj = projectWorldPoint(
                  targetWorld,
                  this.camera.viewProjectionMatrix,
                  width,
                  height,
                );
                if (proj.visible) {
                  snapIndicator = {
                    worldPoint: targetWorld,
                    kind: 'grid',
                    label: 'Сетка',
                    screenX: proj.x,
                    screenY: proj.y,
                    targetObjectId: null,
                  };
                }
              }
              worldDelta = {
                x: axisDir.x * delta,
                y: axisDir.y * delta,
                z: axisDir.z * delta,
              };
            }
          }
        }

        let localDelta = worldDelta;
        if (drag.hasInvWorldMatrix) {
          const localA = mat4TransformPoint(vec3(), drag.invWorldMatrixAtStart, drag.pivotWorld);
          const localB = mat4TransformPoint(vec3(), drag.invWorldMatrixAtStart, {
            x: drag.pivotWorld.x + worldDelta.x,
            y: drag.pivotWorld.y + worldDelta.y,
            z: drag.pivotWorld.z + worldDelta.z,
          });
          localDelta = {
            x: localB.x - localA.x,
            y: localB.y - localA.y,
            z: localB.z - localA.z,
          };
        }

        for (const [vid, bp] of drag.beforeVertices) {
          nextPositions.set(vid, {
            x: bp.x + localDelta.x,
            y: bp.y + localDelta.y,
            z: bp.z + localDelta.z,
          });
        }
      } else if (drag.mode === 'rotate' && drag.axis !== 'center') {
        const axisDir = getGizmoAxisVector(drag.axis, drag.basis);
        let angle = this.computeDragAngleDelta(drag, axisDir, worldRay, screenX, screenY);
        if (snapActive) {
          angle = snapAngleDeltaRadians(angle, snap.angleStepDeg);
        }
        mat4FromAxisAngle(this.rotMatScratch, axisDir, angle);

        const pWorld = vec3();
        const rel = vec3();
        const relRot = vec3();

        for (const [vid, bp] of drag.beforeVertices) {
          mat4TransformPoint(pWorld, drag.worldMatrixAtStart, bp);
          rel.x = pWorld.x - drag.pivotWorld.x;
          rel.y = pWorld.y - drag.pivotWorld.y;
          rel.z = pWorld.z - drag.pivotWorld.z;
          mat4TransformPoint(relRot, this.rotMatScratch, rel);

          const nextWorld = vec3(
            drag.pivotWorld.x + relRot.x,
            drag.pivotWorld.y + relRot.y,
            drag.pivotWorld.z + relRot.z,
          );
          if (drag.hasInvWorldMatrix) {
            nextPositions.set(vid, mat4TransformPoint(vec3(), drag.invWorldMatrixAtStart, nextWorld));
          } else {
            nextPositions.set(vid, nextWorld);
          }
        }
      } else if (drag.mode === 'scale') {
        if (drag.axis === 'center') {
          let factor = Math.max(0.05, 1 + (drag.startScreenY - screenY) / 140);
          if (snapActive) {
            factor = Math.max(0.05, snapScalarToStep(factor, snap.scaleStep));
          }
          const piv = drag.localPivot;
          for (const [vid, bp] of drag.beforeVertices) {
            nextPositions.set(vid, {
              x: piv.x + (bp.x - piv.x) * factor,
              y: piv.y + (bp.y - piv.y) * factor,
              z: piv.z + (bp.z - piv.z) * factor,
            });
          }
        } else {
          const axisDir = getGizmoAxisVector(drag.axis, drag.basis);
          const curParam = closestParameterOnAxis(drag.pivotWorld, axisDir, worldRay);
          let factor = 1;
          if (curParam !== null && drag.startAxisParam !== null) {
            factor = Math.max(
              0.05,
              1 + (curParam - drag.startAxisParam) / Math.max(drag.gizmoScale, 0.2),
            );
            if (snapActive) {
              factor = Math.max(0.05, snapScalarToStep(factor, snap.scaleStep));
            }
          }

          const pWorld = vec3();
          for (const [vid, bp] of drag.beforeVertices) {
            mat4TransformPoint(pWorld, drag.worldMatrixAtStart, bp);
            const rx = pWorld.x - drag.pivotWorld.x;
            const ry = pWorld.y - drag.pivotWorld.y;
            const rz = pWorld.z - drag.pivotWorld.z;
            const proj = rx * axisDir.x + ry * axisDir.y + rz * axisDir.z;
            const deltaScale = proj * (factor - 1);

            const nextWorld = vec3(
              drag.pivotWorld.x + rx + axisDir.x * deltaScale,
              drag.pivotWorld.y + ry + axisDir.y * deltaScale,
              drag.pivotWorld.z + rz + axisDir.z * deltaScale,
            );
            if (drag.hasInvWorldMatrix) {
              nextPositions.set(vid, mat4TransformPoint(vec3(), drag.invWorldMatrixAtStart, nextWorld));
            } else {
              nextPositions.set(vid, nextWorld);
            }
          }
        }
      }

      if (nextPositions.size > 0) {
        obj.mesh.applyVertexPositions(nextPositions);
        obj.updateWorldMatrices(true);
        this.callbacks.onRenderNeeded();
      }
      this.callbacks.onSnapIndicatorChange(snapIndicator);
    }
  }

  private finishGizmoDrag(): void {
    const drag = this.gizmoDrag;
    this.gizmoDrag = null;
    this.callbacks.onActiveGizmoAxisChange(null);
    this.callbacks.onSnapIndicatorChange(null);
    if (!drag || !drag.hasMoved) return;

    const obj = this.scene.getObject(drag.objectId);
    if (!obj) return;

    if (!drag.isSubElement && drag.beforeTransform) {
      const after: TransformSnapshot = {
        position: { ...obj.transform.position },
        rotation: { ...obj.transform.rotation },
        scale: { ...obj.transform.scale },
      };
      this.callbacks.onCommitObjectTransform(drag.objectId, drag.beforeTransform, after, drag.mode);
    } else if (drag.isSubElement && drag.beforeVertices && obj.mesh) {
      const after = new Map<EntityId, Vec3>();
      for (const vid of drag.beforeVertices.keys()) {
        const v = obj.mesh.vertices.get(vid);
        if (v) after.set(vid, { x: v.x, y: v.y, z: v.z });
      }
      this.callbacks.onCommitVerticesTransform(drag.objectId, drag.beforeVertices, after, drag.mode);
    }
  }

  private cancelGizmoDrag(): void {
    const drag = this.gizmoDrag;
    this.gizmoDrag = null;
    this.callbacks.onActiveGizmoAxisChange(null);
    this.callbacks.onSnapIndicatorChange(null);
    if (!drag) return;

    const obj = this.scene.getObject(drag.objectId);
    if (!obj) return;

    if (!drag.isSubElement && drag.beforeTransform) {
      obj.transform.setPosition(
        drag.beforeTransform.position.x,
        drag.beforeTransform.position.y,
        drag.beforeTransform.position.z,
      );
      obj.transform.setRotation(
        drag.beforeTransform.rotation.x,
        drag.beforeTransform.rotation.y,
        drag.beforeTransform.rotation.z,
      );
      obj.transform.setScale(
        drag.beforeTransform.scale.x,
        drag.beforeTransform.scale.y,
        drag.beforeTransform.scale.z,
      );
      this.scene.updateWorldMatrices();
    } else if (drag.isSubElement && drag.beforeVertices && obj.mesh) {
      obj.mesh.applyVertexPositions(drag.beforeVertices);
      obj.updateWorldMatrices(true);
    }
    this.callbacks.onRenderNeeded();
  }

  private readonly handlePointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.element.hasPointerCapture(e.pointerId)) {
      try {
        this.element.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
    }

    if (this.sectionDrawSession && this.sectionDrawSession.pointerId === e.pointerId) {
      const session = this.sectionDrawSession;
      this.sectionDrawSession = null;
      this.callbacks.onSectionLineOverlayChange(null);
      if (session.active) {
        const coords = this.getLocalPointerCoords(e);
        this.scene.updateWorldMatrices();
        this.camera.updateMatrices();
        const startRay = screenPointToWorldRay(
          session.startX,
          session.startY,
          coords.width,
          coords.height,
          this.camera.viewProjectionMatrix,
        );
        const endRay = screenPointToWorldRay(
          session.currentX,
          session.currentY,
          coords.width,
          coords.height,
          this.camera.viewProjectionMatrix,
        );
        const sel = this.callbacks.getSelection();
        const selObj =
          sel.selectedObjectId !== null ? this.scene.getObject(sel.selectedObjectId) : undefined;
        const centerInfo = computeObjectWorldCenterAndRadius(selObj);
        const fallbackCenter = centerInfo ? centerInfo.center : this.camera.target;
        const nextPlane = createSectionPlaneFromScreenLine(
          this.callbacks.getSectionPlane(),
          startRay,
          endRay,
          this.camera.getForwardVector(),
          fallbackCenter,
        );
        if (nextPlane) {
          this.callbacks.onSectionPlaneChange(nextPlane);
        }
      }
      return;
    }

    if (this.sectionHandleDrag && this.sectionHandleDrag.pointerId === e.pointerId) {
      this.sectionHandleDrag = null;
      this.callbacks.onSectionDragActiveChange(false);
      return;
    }

    if (this.boxSelectSession && this.boxSelectSession.pointerId === e.pointerId) {
      const session = this.boxSelectSession;
      this.boxSelectSession = null;
      if (session.active) {
        this.callbacks.onBoxSelectChange(null);
        this.tapCandidate = null;
        this.lastTapUp = null;
        const coords = this.getLocalPointerCoords(e);
        this.scene.updateWorldMatrices();
        this.camera.updateMatrices();
        const selection = this.callbacks.getSelection();
        const result = pickElementsInBox(
          this.scene,
          selection.selectedObjectId,
          selection.mode,
          session.startLocalX,
          session.startLocalY,
          coords.x,
          coords.y,
          coords.width,
          coords.height,
          this.camera.viewProjectionMatrix,
          this.camera.position,
          null,
        );
        this.callbacks.onBoxSelectCommit(result, session.additive);
        return;
      }
    }

    if (this.gizmoDrag) {
      this.finishGizmoDrag();
      return;
    }

    if (
      this.tapCandidate &&
      this.tapCandidate.pointerId === e.pointerId &&
      !this.tapCandidate.moved &&
      this.tapCandidate.button === 0 &&
      this.pointers.size === 0
    ) {
      this.handleTapSelection(e);
      if (!this.tapCandidate.fromDoubleTap) {
        this.lastTapUp = {
          time: performance.now(),
          x: e.clientX,
          y: e.clientY,
        };
      }
    } else if (this.tapCandidate && this.tapCandidate.pointerId === e.pointerId && this.tapCandidate.moved) {
      this.lastTapUp = null;
    }

    if (this.tapCandidate && this.tapCandidate.pointerId === e.pointerId) {
      this.tapCandidate = null;
    }

    if (this.pointers.size === 2) {
      this.syncTwoFingerBaseline();
    } else {
      this.lastPinchDistance = 0;
      this.twoFingerStartPinchDist = 0;
      this.twoFingerSwipeTriggered = false;
    }
  };

  private handleTapSelection(e: PointerEvent): void {
    const coords = this.getLocalPointerCoords(e);
    this.scene.updateWorldMatrices();
    this.camera.updateMatrices();

    const worldRay = screenPointToWorldRay(
      coords.x,
      coords.y,
      coords.width,
      coords.height,
      this.camera.viewProjectionMatrix,
    );

    const selection = this.callbacks.getSelection();
    const additive = this.callbacks.isMultiSelectActive();

    if (selection.mode === 'object') {
      const hit = pickSceneObject(this.scene, worldRay, Infinity, null);
      this.callbacks.onPickObject(hit ? hit.objectId : null);
      return;
    }

    // Sub-element mode (vertex / edge / face) with full scene occlusion filtering
    if (selection.selectedObjectId !== null) {
      const obj = this.scene.getObject(selection.selectedObjectId);
      if (obj) {
        const hit = pickMeshElement(
          obj,
          selection.mode,
          worldRay,
          coords.x,
          coords.y,
          coords.width,
          coords.height,
          this.camera.viewProjectionMatrix,
          24,
          this.scene,
          null,
        );
        this.callbacks.onPickElement(hit, additive);
        return;
      }
    }

    // Fallback: if no object was selected, try picking an object first
    const objHit = pickSceneObject(this.scene, worldRay, Infinity, null);
    if (objHit) {
      this.callbacks.onPickObject(objHit.objectId);
    }
  }

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.camera.zoomWheel(e.deltaY);
    this.callbacks.onRenderNeeded();
  };

  private syncTwoFingerBaseline(): void {
    const [p1, p2] = Array.from(this.pointers.values());
    const cx = (p1.x + p2.x) * 0.5;
    const cy = (p1.y + p2.y) * 0.5;
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    this.lastTwoFingerCenterX = cx;
    this.lastTwoFingerCenterY = cy;
    this.lastPinchDistance = dist;
    this.twoFingerStartCenterX = cx;
    this.twoFingerStartCenterY = cy;
    this.twoFingerStartPinchDist = dist;
    this.twoFingerSwipeTriggered = false;
  }

  public dispose(): void {
    this.element.removeEventListener('pointerdown', this.handlePointerDown);
    this.element.removeEventListener('pointermove', this.handlePointerMove);
    this.element.removeEventListener('pointerup', this.handlePointerUp);
    this.element.removeEventListener('pointercancel', this.handlePointerUp);
    this.element.removeEventListener('wheel', this.handleWheel);
    this.element.removeEventListener('contextmenu', this.handleContextMenu);
    this.pointers.clear();
  }
}
