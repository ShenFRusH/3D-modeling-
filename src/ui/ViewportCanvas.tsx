import { useEffect, useRef, useState } from 'react';
import type { TransformSnapshot } from '../core/command/transformCommands';
import type { EntityId } from '../core/id';
import type { Vec3 } from '../core/math/vec3';
import type { SceneGraph } from '../core/scene/sceneGraph';
import type { SelectionState } from '../core/selection/selection';
import type { BoxSelectionResult, ElementPickResult } from '../core/spatial/picking';
import type {
  GizmoAxis,
  GizmoMode,
  TransformSpace,
} from '../core/tools/gizmoMath';
import type { SnapPointResult, SnapSettings, SnapType } from '../core/tools/snapping';
import type {
  CameraProjectionMode,
  CameraViewPreset,
  SectionPlaneState,
} from '../core/tools/sectionPlane';
import {
  computeObjectWorldCenterAndRadius,
  getEffectiveClipPlane,
} from '../core/tools/sectionPlane';
import {
  ViewportRenderer,
  type RenderStats,
  type ShadingMode,
} from '../render/viewportRenderer';
import {
  ViewportInputController,
  type BoxSelectOverlayState,
  type SectionLineOverlayState,
} from '../tools/inputController';

export interface CameraCommand {
  seq: number;
  kind: 'preset' | 'alignSection' | 'focusObject' | 'reset';
  preset?: CameraViewPreset;
}

interface ViewportCanvasProps {
  scene: SceneGraph;
  sceneRevision: number;
  shadingMode: ShadingMode;
  showGrid: boolean;
  gridStep: number;
  showAxes: boolean;
  selection: SelectionState;
  gizmoMode: GizmoMode;
  transformSpace: TransformSpace;
  gizmoSizeScale: number;
  cameraSensitivity: number;
  snapSettings: SnapSettings;
  multiSelect: boolean;
  moveWholeObject: boolean;
  sectionPlane: SectionPlaneState;
  cameraLockedToObject: boolean;
  activeView: CameraViewPreset | 'section' | null;
  projectionMode: CameraProjectionMode;
  cameraCommand: CameraCommand | null;
  onSectionPlaneChange: (next: SectionPlaneState) => void;
  onCycleViewPreset: (direction: 'next' | 'prev') => void;
  onStats: (stats: RenderStats) => void;
  onPickObject: (objectId: EntityId | null) => void;
  onPickElement: (pick: ElementPickResult | null, additive: boolean) => void;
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
}

export function ViewportCanvas({
  scene,
  sceneRevision,
  shadingMode,
  showGrid,
  gridStep,
  showAxes,
  selection,
  gizmoMode,
  transformSpace,
  gizmoSizeScale,
  cameraSensitivity,
  snapSettings,
  multiSelect,
  moveWholeObject,
  sectionPlane,
  cameraLockedToObject,
  activeView,
  projectionMode,
  cameraCommand,
  onSectionPlaneChange,
  onCycleViewPreset,
  onStats,
  onPickObject,
  onPickElement,
  onBoxSelectCommit,
  onCommitObjectTransform,
  onCommitVerticesTransform,
}: ViewportCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ViewportRenderer | null>(null);

  const selectionRef = useRef(selection);
  const gizmoModeRef = useRef(gizmoMode);
  const transformSpaceRef = useRef(transformSpace);
  const gizmoSizeScaleRef = useRef(gizmoSizeScale);
  const cameraSensitivityRef = useRef(cameraSensitivity);
  const snapSettingsRef = useRef(snapSettings);
  const multiSelectRef = useRef(multiSelect);
  const moveWholeObjectRef = useRef(moveWholeObject);
  const sectionPlaneRef = useRef(sectionPlane);
  const activeViewRef = useRef(activeView);
  const projectionModeRef = useRef(projectionMode);
  const cameraLockedRef = useRef(cameraLockedToObject);
  const activeGizmoAxisRef = useRef<GizmoAxis | null>(null);
  const activeSectionDragRef = useRef(false);

  const onStatsRef = useRef(onStats);
  const onSectionPlaneChangeRef = useRef(onSectionPlaneChange);
  const onCycleViewPresetRef = useRef(onCycleViewPreset);
  const onPickObjectRef = useRef(onPickObject);
  const onPickElementRef = useRef(onPickElement);
  const onBoxSelectCommitRef = useRef(onBoxSelectCommit);
  const onCommitObjRef = useRef(onCommitObjectTransform);
  const onCommitVertsRef = useRef(onCommitVerticesTransform);

  selectionRef.current = selection;
  gizmoModeRef.current = gizmoMode;
  transformSpaceRef.current = transformSpace;
  gizmoSizeScaleRef.current = gizmoSizeScale;
  cameraSensitivityRef.current = cameraSensitivity;
  snapSettingsRef.current = snapSettings;
  multiSelectRef.current = multiSelect;
  moveWholeObjectRef.current = moveWholeObject;
  sectionPlaneRef.current = sectionPlane;
  activeViewRef.current = activeView;
  projectionModeRef.current = projectionMode;
  cameraLockedRef.current = cameraLockedToObject;
  onStatsRef.current = onStats;
  onSectionPlaneChangeRef.current = onSectionPlaneChange;
  onCycleViewPresetRef.current = onCycleViewPreset;
  onPickObjectRef.current = onPickObject;
  onPickElementRef.current = onPickElement;
  onBoxSelectCommitRef.current = onBoxSelectCommit;
  onCommitObjRef.current = onCommitObjectTransform;
  onCommitVertsRef.current = onCommitVerticesTransform;

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [boxSelect, setBoxSelect] = useState<BoxSelectOverlayState | null>(null);
  const [sectionLine, setSectionLine] = useState<SectionLineOverlayState | null>(null);
  const [snapIndicator, setSnapIndicator] = useState<SnapPointResult | null>(null);

  // Mount WebGL 2.0 renderer & input controller exactly once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: ViewportRenderer;
    let input: ViewportInputController;
    let resizeObserver: ResizeObserver | null = null;

    try {
      renderer = new ViewportRenderer(canvas, scene, (stats) => {
        onStatsRef.current(stats);
      });
      rendererRef.current = renderer;

      input = new ViewportInputController(canvas, scene, renderer.camera, {
        getSelection: () => selectionRef.current,
        getGizmoMode: () => gizmoModeRef.current,
        getTransformSpace: () => transformSpaceRef.current,
        getGizmoSizeScale: () => gizmoSizeScaleRef.current,
        getCameraSensitivity: () => cameraSensitivityRef.current,
        getSnapSettings: () => snapSettingsRef.current,
        getSectionPlane: () => sectionPlaneRef.current,
        getActiveView: () => activeViewRef.current,
        getProjectionMode: () => projectionModeRef.current,
        isCameraLockedToObject: () => cameraLockedRef.current,
        isMultiSelectActive: () => multiSelectRef.current,
        isMoveWholeObject: () => moveWholeObjectRef.current,
        onActiveGizmoAxisChange: (axis) => {
          if (activeGizmoAxisRef.current !== axis) {
            activeGizmoAxisRef.current = axis;
            renderer.setOptions({ activeGizmoAxis: axis });
          }
        },
        onSnapIndicatorChange: (indicator) => setSnapIndicator(indicator),
        onSectionPlaneChange: (next) => onSectionPlaneChangeRef.current(next),
        onSectionDragActiveChange: (active) => {
          activeSectionDragRef.current = active;
          renderer.setOptions({ activeSectionDrag: active });
        },
        onSectionLineOverlayChange: (line) => setSectionLine(line),
        onCycleViewPreset: (dir) => onCycleViewPresetRef.current(dir),
        onPickObject: (id) => onPickObjectRef.current(id),
        onPickElement: (pick, additive) => onPickElementRef.current(pick, additive),
        onBoxSelectChange: (box) => setBoxSelect(box),
        onBoxSelectCommit: (result, additive) => onBoxSelectCommitRef.current(result, additive),
        onCommitObjectTransform: (id, before, after, mode) =>
          onCommitObjRef.current(id, before, after, mode),
        onCommitVerticesTransform: (id, before, after, mode) =>
          onCommitVertsRef.current(id, before, after, mode),
        onRenderNeeded: () => renderer.requestRender(),
      });

      const rect = canvas.getBoundingClientRect();
      renderer.resize(rect.width || window.innerWidth, rect.height || window.innerHeight);

      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        renderer.resize(entry.contentRect.width, entry.contentRect.height);
      });
      resizeObserver.observe(canvas);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Не удалось инициализировать WebGL 2.0.',
      );
      return;
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
      renderer.requestRender();
    };

    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      resizeObserver?.disconnect();
      input.dispose();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [scene]);

  // Sync display & selection options on demand without recreating WebGL context
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setOptions({
      shadingMode,
      showGrid,
      gridStep,
      showAxes,
      selection,
      gizmoMode,
      transformSpace,
      gizmoSizeScale,
      activeGizmoAxis: activeGizmoAxisRef.current,
      moveWholeObject,
      sectionPlane,
      activeSectionDrag: activeSectionDragRef.current,
      cameraLockedToObject,
    });
  }, [
    shadingMode,
    showGrid,
    gridStep,
    showAxes,
    selection,
    gizmoMode,
    transformSpace,
    gizmoSizeScale,
    moveWholeObject,
    sectionPlane,
    cameraLockedToObject,
    sceneRevision,
  ]);

  // Sync camera projection mode (perspective / orthographic)
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.camera.setProjectionMode(projectionMode);
    renderer.requestRender();
  }, [projectionMode]);

  // Execute one-shot camera commands (view presets, focus object, align to section, reset)
  useEffect(() => {
    if (!cameraCommand || cameraCommand.seq === 0) return;
    const renderer = rendererRef.current;
    if (!renderer) return;
    scene.updateWorldMatrices();

    if (cameraCommand.kind === 'reset') {
      renderer.camera.reset();
    } else if (cameraCommand.kind === 'preset' && cameraCommand.preset) {
      renderer.camera.setViewPreset(cameraCommand.preset);
    } else if (cameraCommand.kind === 'alignSection') {
      const eff = getEffectiveClipPlane(sectionPlaneRef.current);
      if (eff) {
        renderer.camera.setTarget(sectionPlaneRef.current.point);
        renderer.camera.alignToNormal(eff.normal, true);
      }
    } else if (cameraCommand.kind === 'focusObject') {
      const selId = selectionRef.current.selectedObjectId;
      const obj = selId !== null ? scene.getObject(selId) : undefined;
      const info = computeObjectWorldCenterAndRadius(obj);
      if (info) {
        const framingDist = Math.max(2.6, Math.min(28, info.radius * 3.4));
        renderer.camera.setTarget(info.center, framingDist);
      }
    }
    renderer.requestRender();
  }, [cameraCommand, scene]);

  if (errorMessage) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#141518] p-6 text-center">
        <div className="max-w-md rounded-xl border border-white/10 bg-[#1c1e23] p-6">
          <h1 className="text-lg font-semibold text-[#e8eaee]">Ошибка 3D-рендера</h1>
          <p className="mt-2 text-sm text-[#a6acb8]">{errorMessage}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 h-full w-full overflow-hidden bg-[#141518]">
      <canvas
        ref={canvasRef}
        data-testid="viewport-canvas"
        aria-label="3D-вьюпорт сцены"
        className={`block h-full w-full touch-none ${
          sectionPlane.drawMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />
      {sectionLine && renderSectionLineOverlay(sectionLine)}
      {boxSelect && (
        <svg
          data-testid="box-select-overlay"
          data-crossing={boxSelect.crossing ? 'true' : 'false'}
          className="pointer-events-none fixed inset-0 z-10 h-full w-full"
          aria-hidden="true"
        >
          <rect
            x={Math.min(boxSelect.startX, boxSelect.currentX)}
            y={Math.min(boxSelect.startY, boxSelect.currentY)}
            width={Math.max(1, Math.abs(boxSelect.currentX - boxSelect.startX))}
            height={Math.max(1, Math.abs(boxSelect.currentY - boxSelect.startY))}
            fill={boxSelect.crossing ? 'rgba(34, 197, 94, 0.14)' : 'rgba(59, 130, 246, 0.14)'}
            stroke={boxSelect.crossing ? '#22c55e' : '#3b82f6'}
            strokeWidth={2}
            strokeDasharray={boxSelect.crossing ? '6 4' : undefined}
          />
        </svg>
      )}
      {snapIndicator && (
        <svg
          data-testid="snap-indicator"
          data-snap-kind={snapIndicator.kind}
          className="pointer-events-none fixed inset-0 z-10 h-full w-full"
          aria-hidden="true"
        >
          {renderCadSnapGlyph(snapIndicator.kind, snapIndicator.screenX, snapIndicator.screenY)}
          <g transform={`translate(${snapIndicator.screenX + 12}, ${snapIndicator.screenY - 10})`}>
            <rect
              x={0}
              y={-11}
              width={snapIndicator.label.length * 7 + 12}
              height={18}
              rx={4}
              fill="rgba(20, 21, 24, 0.9)"
              stroke="#facc15"
              strokeWidth={1}
            />
            <text
              x={6}
              y={2}
              fill="#fef08a"
              fontSize={11}
              fontWeight={600}
              fontFamily="system-ui, sans-serif"
            >
              {snapIndicator.label}
            </text>
          </g>
        </svg>
      )}
      {contextLost && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center bg-[#141518]/90">
          <div className="rounded-xl border border-white/10 bg-[#1c1e23] px-5 py-3 text-sm text-[#e8eaee]">
            Контекст WebGL потерян — выполняется восстановление…
          </div>
        </div>
      )}
    </div>
  );
}

function renderSectionLineOverlay(line: SectionLineOverlayState) {
  const dx = line.currentX - line.startX;
  const dy = line.currentY - line.startY;
  const len = Math.hypot(dx, dy);
  const mx = (line.startX + line.currentX) * 0.5;
  const my = (line.startY + line.currentY) * 0.5;
  // Perpendicular indicator arrow showing the clipped-away direction
  const nx = len > 4 ? -dy / len : 0;
  const ny = len > 4 ? dx / len : -1;

  return (
    <svg
      data-testid="section-line-overlay"
      className="pointer-events-none fixed inset-0 z-10 h-full w-full"
      aria-hidden="true"
    >
      <line
        x1={line.startX}
        y1={line.startY}
        x2={line.currentX}
        y2={line.currentY}
        stroke="#38bdf8"
        strokeWidth={2.5}
        strokeDasharray="8 5"
      />
      {len > 12 && (
        <g>
          <line
            x1={mx}
            y1={my}
            x2={mx + nx * 24}
            y2={my + ny * 24}
            stroke="#f59e0b"
            strokeWidth={2.5}
          />
          <circle cx={mx + nx * 24} cy={my + ny * 24} r={4} fill="#f59e0b" />
        </g>
      )}
      <circle cx={line.startX} cy={line.startY} r={5} fill="#38bdf8" stroke="#0f172a" strokeWidth={1.5} />
      <circle cx={line.currentX} cy={line.currentY} r={5} fill="#38bdf8" stroke="#0f172a" strokeWidth={1.5} />
    </svg>
  );
}

function renderCadSnapGlyph(kind: SnapType, x: number, y: number) {
  const stroke = '#facc15';
  switch (kind) {
    case 'vertex':
      return (
        <rect
          x={x - 6}
          y={y - 6}
          width={12}
          height={12}
          fill="rgba(250, 204, 21, 0.16)"
          stroke={stroke}
          strokeWidth={2}
        />
      );
    case 'midpoint':
      return (
        <polygon
          points={`${x},${y - 7} ${x + 7},${y + 6} ${x - 7},${y + 6}`}
          fill="rgba(250, 204, 21, 0.16)"
          stroke={stroke}
          strokeWidth={2}
        />
      );
    case 'center':
      return (
        <g stroke={stroke} strokeWidth={2} fill="none">
          <circle cx={x} cy={y} r={6} fill="rgba(250, 204, 21, 0.14)" />
          <line x1={x - 4} y1={y} x2={x + 4} y2={y} strokeWidth={1.5} />
          <line x1={x} y1={y - 4} x2={x} y2={y + 4} strokeWidth={1.5} />
        </g>
      );
    case 'edge':
      return (
        <polygon
          points={`${x - 6},${y - 6} ${x + 6},${y - 6} ${x - 6},${y + 6} ${x + 6},${y + 6}`}
          fill="rgba(250, 204, 21, 0.16)"
          stroke={stroke}
          strokeWidth={1.8}
        />
      );
    case 'face':
      return (
        <g>
          <circle
            cx={x}
            cy={y}
            r={7}
            fill="rgba(250, 204, 21, 0.12)"
            stroke={stroke}
            strokeWidth={1.8}
          />
          <circle cx={x} cy={y} r={2.2} fill={stroke} />
        </g>
      );
    case 'grid':
      return (
        <g stroke={stroke} strokeWidth={2}>
          <line x1={x - 7} y1={y} x2={x + 7} y2={y} />
          <line x1={x} y1={y - 7} x2={x} y2={y + 7} />
        </g>
      );
  }
}
