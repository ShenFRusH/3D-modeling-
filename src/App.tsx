import { useCallback, useEffect, useRef, useState } from 'react';
import { CommandHistory } from './core/command/command';
import {
  ModifyMeshCommand,
  snapshotSelection,
  type SelectionSnapshot,
} from './core/command/modelingCommands';
import {
  AddObjectCommand,
  AddObjectsBatchCommand,
  CreateGroupCommand,
  DeleteObjectCommand,
  MirrorObjectInPlaceCommand,
  RenameObjectCommand,
  ToggleVisibilityCommand,
  UngroupCommand,
  UpdateObjectMaterialCommand,
  UpdateObjectParamsCommand,
} from './core/command/sceneCommands';
import {
  TransformObjectCommand,
  TransformVerticesCommand,
  type TransformSnapshot,
} from './core/command/transformCommands';
import type { EntityId } from './core/id';
import type { Vec3 } from './core/math/vec3';
import type { HalfEdgeMesh, MeshSnapshot } from './core/mesh/halfEdge';
import {
  bevelSelection,
  closeMeshOpenings,
  deleteMeshSelection,
  extrudeSelection,
  insetSelection,
  loopCutSelection,
  mergeSelection,
  type ModelingOperationType,
  type ModelingResult,
} from './core/mesh/modelingTools';
import type { PrimitiveParams, PrimitiveType } from './core/mesh/primitives';
import { cloneMaterial } from './core/scene/material';
import { SceneGraph, type SceneObjectSummary } from './core/scene/sceneGraph';
import {
  clearSubElementSelection,
  cloneSelectionState,
  createSelectionState,
  type SelectionMode,
  type SelectionState,
} from './core/selection/selection';
import type { BoxSelectionResult, ElementPickResult } from './core/spatial/picking';
import {
  resolveTransformSpace,
  type GizmoMode,
  type TransformSpace,
} from './core/tools/gizmoMath';
import {
  DEFAULT_SNAP_SETTINGS,
  type SnapSettings,
  type SnapType,
} from './core/tools/snapping';
import {
  buildMultipliedObjects,
  cloneSceneObjectTree,
  createClipboardSnapshot,
  createMirroredObjectCopy,
  instantiateClipboardSnapshot,
  resolveMirrorPlaneCoord,
  type CopyWithOffsetOptions,
  type MirrorOptions,
  type MultiplyOptions,
} from './core/tools/copyOperations';
import type { SceneObject } from './core/scene/sceneObject';
import {
  computeObjectWorldCenterAndRadius,
  createDefaultSectionPlane,
  cycleViewPreset,
  flipSectionPlane,
  formatActiveViewLabel,
  getViewPresetInfo,
  setSectionAxis,
  setSectionOffset,
  setSectionTiltAngles,
  type CameraProjectionMode,
  type CameraViewPreset,
  type SectionPlaneState,
} from './core/tools/sectionPlane';
import {
  APP_VERSION,
  DEFAULT_PROJECT_NAME,
  PROJECT_FILE_EXTENSION,
  UPDATE_CHECK_URL,
  sanitizeFileName,
  stripFileExtension,
} from './core/appMeta';
import {
  exportSceneToGltf,
  exportSceneToObj,
  exportSceneToStlBinary,
  importObjToMeshes,
  importStlToMesh,
} from './core/io/meshFormats';
import {
  deserializeSceneProject,
  mergeProjectIntoScene,
  stringifySceneProject,
} from './core/io/projectFormat';
import { checkForAppUpdate, type UpdateCheckStatus } from './core/io/updateChecker';
import {
  getLayoutProfileKind,
  resetHudBlockPlacement,
  resetHudProfile,
  setHudBlockVisible,
  updateHudBlockPosition,
  updateHudProfileOptions,
  type HudBlockId,
  type HudInsets,
  type HudLayoutProfile,
  type HudLayoutState,
} from './core/ui/hudLayout';
import {
  clearAutosaveDraft,
  downloadBinaryFile,
  downloadTextFile,
  loadAppPrefs,
  loadAutosaveDraft,
  loadHudLayout,
  loadRecentProjects,
  pushRecentProject,
  saveAppPrefs,
  saveAutosaveDraft,
  saveHudLayout,
  type RecentProjectEntry,
} from './io/browserFiles';
import type { ExportFormat } from './io/sceneExporter';
import type { RenderStats, ShadingMode } from './render/viewportRenderer';
import { AppMenuDrawer, type SceneInfoSummary } from './ui/AppMenuDrawer';
import {
  CopyOperationsDialog,
  type CopyDialogTab,
} from './ui/CopyOperationsDialog';
import { CreateGroupDialog } from './ui/CreateGroupDialog';
import {
  CreatePrimitiveDialog,
  type CreatePrimitiveConfirmPayload,
} from './ui/CreatePrimitiveDialog';
import { DebugOverlay } from './ui/DebugOverlay';
import { HudEditableBlock, type HudViewportMetrics } from './ui/HudEditableBlock';
import { HudLayoutOverlay } from './ui/HudLayoutOverlay';
import {
  SelectionModeBlock,
  SnapMenuPopover,
  TransformToolsBlock,
} from './ui/ModeToolBar';
import {
  ModelingToolbar,
  type ActiveModelingOpUi,
} from './ui/ModelingToolbar';
import {
  OutlinerPanel,
  type MaterialUpdatePatch,
  type SelectedTransformValues,
} from './ui/OutlinerPanel';
import { PrimitivesPanel } from './ui/PrimitivesPanel';
import {
  GridStepPopover,
  MenuUndoBlock,
  ShadingModeBlock,
  ViewportHelpersBlock,
} from './ui/Toolbar';
import { ViewportCanvas, type CameraCommand } from './ui/ViewportCanvas';
import { ViewsSectionPanel } from './ui/ViewsSectionPanel';

const INITIAL_STATS: RenderStats = {
  fps: 0,
  frameTimeMs: 0,
  visibleObjects: 0,
  culledObjects: 0,
  totalTriangles: 0,
  totalFaces: 0,
  totalVertices: 0,
  drawCalls: 0,
  isSoftwareGl: false,
};

function createInitialScene(): { scene: SceneGraph; selectedId: EntityId } {
  const scene = new SceneGraph();
  const cube = scene.createPrimitiveObject('cube', [0, 0, 0]);
  scene.addObject(cube);
  return { scene, selectedId: cube.id };
}

function getGizmoActionLabel(mode: GizmoMode): string {
  switch (mode) {
    case 'translate':
      return 'Перемещение';
    case 'rotate':
      return 'Поворот';
    case 'scale':
      return 'Масштаб';
  }
}

interface ActiveModelingSession {
  type: 'extrude' | 'inset' | 'bevel' | 'loopCut';
  objectId: EntityId;
  beforeMesh: MeshSnapshot;
  beforeSelection: SelectionSnapshot;
  command: ModifyMeshCommand;
}

const PARAM_OP_CONFIG: Record<
  ActiveModelingOpUi['type'],
  Omit<ActiveModelingOpUi, 'type' | 'param'> & { defaultParam: number }
> = {
  extrude: {
    label: 'Экструзия',
    paramLabel: 'Смещение',
    defaultParam: 0.45,
    min: -1.5,
    max: 2.0,
    step: 0.005,
  },
  inset: {
    label: 'Инсет',
    paramLabel: 'Отступ',
    defaultParam: 0.25,
    min: 0.001,
    max: 0.95,
    step: 0.005,
  },
  bevel: {
    label: 'Фаска',
    paramLabel: 'Ширина',
    defaultParam: 0.14,
    min: 0.001,
    max: 0.49,
    step: 0.005,
  },
  loopCut: {
    label: 'Петля',
    paramLabel: 'Позиция',
    defaultParam: 0.5,
    min: 0.001,
    max: 0.999,
    step: 0.005,
  },
};

function selectionFromSnapshot(snap: SelectionSnapshot): SelectionState {
  return {
    mode: snap.mode,
    selectedObjectId: snap.selectedObjectId,
    selectedVertexIds: new Set(snap.selectedVertexIds),
    selectedEdgeIds: new Set(snap.selectedEdgeIds),
    selectedFaceIds: new Set(snap.selectedFaceIds),
  };
}

function getModelingActionLabel(op: ModelingOperationType): string {
  switch (op) {
    case 'extrude':
      return 'Экструзия';
    case 'inset':
      return 'Инсет';
    case 'bevel':
      return 'Фаска';
    case 'loopCut':
      return 'Разрез петли';
    case 'merge':
      return 'Объединение';
    case 'close':
      return 'Закрытие объекта';
    case 'delete':
      return 'Удаление геометрии';
  }
}

function runModelingToolOnMesh(
  op: ModelingOperationType,
  mesh: HalfEdgeMesh,
  sel: SelectionState,
  param?: number,
): ModelingResult {
  switch (op) {
    case 'extrude':
      return extrudeSelection(mesh, sel, param ?? PARAM_OP_CONFIG.extrude.defaultParam);
    case 'inset':
      return insetSelection(mesh, sel, param ?? PARAM_OP_CONFIG.inset.defaultParam);
    case 'bevel':
      return bevelSelection(mesh, sel, param ?? PARAM_OP_CONFIG.bevel.defaultParam);
    case 'loopCut':
      return loopCutSelection(mesh, sel, param ?? PARAM_OP_CONFIG.loopCut.defaultParam);
    case 'merge':
      return mergeSelection(mesh, sel);
    case 'close':
      return closeMeshOpenings(mesh);
    case 'delete':
      return deleteMeshSelection(mesh, sel);
  }
}

export default function App() {
  const engineRef = useRef<{ scene: SceneGraph; history: CommandHistory } | null>(null);
  const initialSelectedRef = useRef<EntityId | null>(null);

  if (engineRef.current === null) {
    const { scene, selectedId } = createInitialScene();
    engineRef.current = { scene, history: new CommandHistory(100) };
    initialSelectedRef.current = selectedId;
  }

  const scene = engineRef.current.scene;
  const history = engineRef.current.history;

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 && window.innerHeight >= 560 : true,
  );
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));
  const [safeInsets, setSafeInsets] = useState<HudInsets>({
    top: 8,
    bottom: 8,
    left: 8,
    right: 8,
  });
  const safeAreaProbeRef = useRef<HTMLDivElement | null>(null);
  const [hudLayout, setHudLayout] = useState<HudLayoutState>(() => loadHudLayout());
  const [hudEditMode, setHudEditMode] = useState(false);
  const [copyDialogTab, setCopyDialogTab] = useState<CopyDialogTab | null>(null);
  const clipboardSnapshotRef = useRef<SceneObject | null>(null);
  const [clipboardName, setClipboardName] = useState<string | null>(null);

  const [primitivesOpen, setPrimitivesOpen] = useState(false);
  const [outlinerOpen, setOutlinerOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 && window.innerHeight >= 560 : true,
  );

  const initialPrefsRef = useRef(loadAppPrefs());
  const initialPrefs = initialPrefsRef.current;

  const [shadingMode, setShadingMode] = useState<ShadingMode>('solid');
  const [showGrid, setShowGrid] = useState(() => initialPrefs.showGrid ?? true);
  const [gridMenuOpen, setGridMenuOpen] = useState(false);
  const [showAxes, setShowAxes] = useState(() => initialPrefs.showAxes ?? true);
  const [showDebug, setShowDebug] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [activeView, setActiveView] = useState<CameraViewPreset | 'section' | null>('perspective');
  const [projectionMode, setProjectionMode] = useState<CameraProjectionMode>('perspective');
  const [cameraLockedToObject, setCameraLockedToObject] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<CameraCommand | null>(null);
  const cameraCmdSeqRef = useRef(0);
  const [sectionPlane, setSectionPlane] = useState<SectionPlaneState>(() =>
    createDefaultSectionPlane(),
  );

  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('translate');
  const [moveWholeObject, setMoveWholeObject] = useState(false);
  const [transformSpace, setTransformSpace] = useState<TransformSpace>(
    () => initialPrefs.transformSpace ?? 'auto',
  );
  const [gizmoSizeScale, setGizmoSizeScale] = useState(
    () => initialPrefs.gizmoSizeScale ?? 1.0,
  );
  const [cameraSensitivity, setCameraSensitivity] = useState(
    () => initialPrefs.cameraSensitivity ?? 1.0,
  );
  const [autosaveEnabled, setAutosaveEnabled] = useState(
    () => initialPrefs.autosaveEnabled ?? true,
  );
  const [snapSettings, setSnapSettings] = useState<SnapSettings>(() => ({
    ...DEFAULT_SNAP_SETTINGS,
    gridStep: initialPrefs.gridStep ?? DEFAULT_SNAP_SETTINGS.gridStep,
  }));
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);
  const [multiSelect, setMultiSelect] = useState(false);

  // Project lifecycle & menu state
  const [projectName, setProjectName] = useState(DEFAULT_PROJECT_NAME);
  const [isDirty, setIsDirty] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(() =>
    loadRecentProjects(),
  );
  const [autosaveDraft, setAutosaveDraft] = useState(() => loadAutosaveDraft());
  const [updateStatus, setUpdateStatus] = useState<UpdateCheckStatus>({ state: 'idle' });
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const openFileInputRef = useRef<HTMLInputElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const suppressDirtyRef = useRef(false);
  const [pendingPrimitive, setPendingPrimitive] = useState<PrimitiveType | null>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [selection, setSelection] = useState<SelectionState>(() =>
    createSelectionState(initialSelectedRef.current),
  );

  const [sceneRevision, setSceneRevision] = useState(0);
  const [objects, setObjects] = useState<SceneObjectSummary[]>(() =>
    scene.getObjectSummaries(),
  );
  const [stats, setStats] = useState<RenderStats>(INITIAL_STATS);

  const [historyMeta, setHistoryMeta] = useState(() => ({
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undoLabel: history.undoLabel,
    redoLabel: history.redoLabel,
  }));

  const activeOpSessionRef = useRef<ActiveModelingSession | null>(null);
  const [activeOpUi, setActiveOpUi] = useState<ActiveModelingOpUi | null>(null);
  const [modelingFeedback, setModelingFeedback] = useState<string | null>(null);

  const clearModelingUiState = useCallback(() => {
    activeOpSessionRef.current = null;
    setActiveOpUi(null);
    setModelingFeedback(null);
  }, []);

  useEffect(() => {
    const readInsets = (): HudInsets => {
      const probe = safeAreaProbeRef.current;
      if (!probe || typeof window === 'undefined') {
        return { top: 8, bottom: 8, left: 8, right: 8 };
      }
      const cs = window.getComputedStyle(probe);
      const parse = (raw: string) => {
        const n = Number.parseFloat(raw);
        return Number.isFinite(n) ? Math.max(0, n) : 0;
      };
      return {
        top: Math.max(8, parse(cs.paddingTop)),
        bottom: Math.max(8, parse(cs.paddingBottom)),
        left: Math.max(8, parse(cs.paddingLeft)),
        right: Math.max(8, parse(cs.paddingRight)),
      };
    };

    const handleResize = () => {
      const wide = window.innerWidth >= 1024 && window.innerHeight >= 560;
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
      setSafeInsets(readInsets());
      setIsDesktop((prev) => {
        if (prev !== wide) {
          setOutlinerOpen(wide);
        }
        return wide;
      });
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  useEffect(() => {
    saveHudLayout(hudLayout);
  }, [hudLayout]);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    saveAppPrefs({
      transformSpace,
      gizmoSizeScale,
      cameraSensitivity,
      autosaveEnabled,
      showGrid,
      showAxes,
      gridStep: snapSettings.gridStep,
    });
  }, [
    transformSpace,
    gizmoSizeScale,
    cameraSensitivity,
    autosaveEnabled,
    showGrid,
    showAxes,
    snapSettings.gridStep,
  ]);

  useEffect(() => {
    if (!autosaveEnabled || !isDirty) return;
    const timer = window.setTimeout(() => {
      const savedAt = new Date().toISOString();
      const json = stringifySceneProject(scene, {
        projectName,
        selectedObjectId: selection.selectedObjectId,
        savedAt,
      });
      if (saveAutosaveDraft(projectName, json, savedAt)) {
        setAutosaveDraft({ projectName, json, savedAt });
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [autosaveEnabled, isDirty, sceneRevision, projectName, scene, selection.selectedObjectId]);

  const syncFromScene = useCallback(
    (preferredSelectedId?: EntityId | null, keepSubSelection = false) => {
      const nextObjects = scene.getObjectSummaries();
      setObjects(nextObjects);
      setSceneRevision((v) => v + 1);
      if (suppressDirtyRef.current) {
        suppressDirtyRef.current = false;
      } else {
        setIsDirty(true);
      }
      setHistoryMeta({
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        undoLabel: history.undoLabel,
        redoLabel: history.redoLabel,
      });

      setSelection((prev) => {
        const next = cloneSelectionState(prev);
        if (preferredSelectedId !== undefined) {
          if (next.selectedObjectId !== preferredSelectedId) {
            clearSubElementSelection(next);
          }
          next.selectedObjectId = preferredSelectedId;
        } else if (next.selectedObjectId === null || !scene.getObject(next.selectedObjectId)) {
          clearSubElementSelection(next);
          next.selectedObjectId =
            nextObjects.length > 0 ? nextObjects[nextObjects.length - 1].id : null;
        } else if (!keepSubSelection) {
          // Prune deleted vertices/edges/faces if any
          const obj = scene.getObject(next.selectedObjectId);
          const mesh = obj?.getEvaluatedMesh();
          if (mesh) {
            for (const id of next.selectedVertexIds) {
              if (!mesh.vertices.has(id)) next.selectedVertexIds.delete(id);
            }
            for (const id of next.selectedEdgeIds) {
              if (!mesh.edges.has(id)) next.selectedEdgeIds.delete(id);
            }
            for (const id of next.selectedFaceIds) {
              if (!mesh.faces.has(id)) next.selectedFaceIds.delete(id);
            }
          }
        }
        return next;
      });
    },
    [scene, history],
  );

  const restoreSelectionFromSnapshot = useCallback((snap: SelectionSnapshot) => {
    setSelection(selectionFromSnapshot(snap));
  }, []);

  const handleRequestAddPrimitive = useCallback((type: PrimitiveType) => {
    setPrimitivesOpen(false);
    setPendingPrimitive(type);
  }, []);

  const handleConfirmAddPrimitive = useCallback(
    (payload: CreatePrimitiveConfirmPayload) => {
      clearModelingUiState();
      const pos = scene.computeNextSpawnPosition();
      const obj = scene.createPrimitiveObject(payload.type, pos, {
        name: payload.name,
        params: payload.params,
        baseColor: payload.baseColor,
        texturePreset: payload.texturePreset,
      });
      history.execute(new AddObjectCommand(scene, obj));
      setPendingPrimitive(null);
      syncFromScene(obj.id);
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleDeleteObject = useCallback(
    (id: EntityId) => {
      clearModelingUiState();
      history.execute(new DeleteObjectCommand(scene, id));
      syncFromScene();
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleRenameObject = useCallback(
    (id: EntityId, nextName: string) => {
      const obj = scene.getObject(id);
      if (!obj || obj.name === nextName.trim()) return;
      history.execute(new RenameObjectCommand(scene, id, nextName));
      syncFromScene(id, true);
    },
    [scene, history, syncFromScene],
  );

  const handleConfirmCreateGroup = useCallback(
    (groupName: string, memberIds: EntityId[]) => {
      if (memberIds.length === 0) return;
      clearModelingUiState();
      const cmd = new CreateGroupCommand(scene, groupName, memberIds);
      history.execute(cmd);
      setCreateGroupOpen(false);
      setSelection((prev) => {
        const next = cloneSelectionState(prev);
        next.mode = 'object';
        clearSubElementSelection(next);
        next.selectedObjectId = cmd.groupId;
        return next;
      });
      syncFromScene(cmd.groupId);
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleUngroup = useCallback(
    (groupId: EntityId) => {
      const grp = scene.getObject(groupId);
      if (!grp || !grp.isGroup) return;
      const firstChildId = grp.children[0]?.id ?? null;
      clearModelingUiState();
      history.execute(new UngroupCommand(scene, groupId));
      syncFromScene(firstChildId);
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleToggleVisibility = useCallback(
    (id: EntityId, nextVisible: boolean) => {
      history.execute(new ToggleVisibilityCommand(scene, id, nextVisible));
      syncFromScene(id, true);
    },
    [scene, history, syncFromScene],
  );

  const handleUndo = useCallback(() => {
    if (!history.canUndo) return;
    clearModelingUiState();
    history.undo();
    syncFromScene(undefined, true);
  }, [history, syncFromScene, clearModelingUiState]);

  const handleRedo = useCallback(() => {
    if (!history.canRedo) return;
    clearModelingUiState();
    history.redo();
    syncFromScene(undefined, true);
  }, [history, syncFromScene, clearModelingUiState]);

  const handleSelectObject = useCallback(
    (id: EntityId | null) => {
      clearModelingUiState();
      setSelection((prev) => {
        const next = cloneSelectionState(prev);
        if (next.selectedObjectId !== id) {
          clearSubElementSelection(next);
        }
        next.selectedObjectId = id;
        return next;
      });
    },
    [clearModelingUiState],
  );

  const handleSelectionModeChange = useCallback(
    (mode: SelectionMode) => {
      clearModelingUiState();
      setSelection((prev) => {
        const next = cloneSelectionState(prev);
        next.mode = mode;
        clearSubElementSelection(next);
        return next;
      });
    },
    [clearModelingUiState],
  );

  const handlePickElement = useCallback(
    (pick: ElementPickResult | null, additive: boolean) => {
      clearModelingUiState();
      setSelection((prev) => {
        const next = cloneSelectionState(prev);
        if (!pick) {
          if (!additive) {
            clearSubElementSelection(next);
          }
          return next;
        }

        const targetSet =
          pick.mode === 'vertex'
            ? next.selectedVertexIds
            : pick.mode === 'edge'
              ? next.selectedEdgeIds
              : next.selectedFaceIds;

        if (!additive) {
          clearSubElementSelection(next);
          targetSet.add(pick.elementId);
        } else if (targetSet.has(pick.elementId)) {
          targetSet.delete(pick.elementId);
        } else {
          targetSet.add(pick.elementId);
        }
        return next;
      });
    },
    [clearModelingUiState],
  );

  const handleBoxSelectCommit = useCallback(
    (result: BoxSelectionResult, additive: boolean) => {
      clearModelingUiState();
      if (result.mode === 'object') {
        if (result.objectId !== null) {
          handleSelectObject(result.objectId);
        } else if (!additive) {
          handleSelectObject(null);
        }
        return;
      }

      setSelection((prev) => {
        const next = cloneSelectionState(prev);
        const targetSet =
          result.mode === 'vertex'
            ? next.selectedVertexIds
            : result.mode === 'edge'
              ? next.selectedEdgeIds
              : next.selectedFaceIds;

        if (!additive) {
          clearSubElementSelection(next);
        }
        for (const id of result.elementIds) {
          targetSet.add(id);
        }
        return next;
      });
    },
    [clearModelingUiState, handleSelectObject],
  );

  const handleClearSubSelection = useCallback(() => {
    clearModelingUiState();
    setSelection((prev) => {
      const next = cloneSelectionState(prev);
      clearSubElementSelection(next);
      return next;
    });
  }, [clearModelingUiState]);

  const handleCommitObjectTransform = useCallback(
    (
      objectId: EntityId,
      before: TransformSnapshot,
      after: TransformSnapshot,
      mode: GizmoMode,
    ) => {
      clearModelingUiState();
      history.execute(
        new TransformObjectCommand(
          scene,
          objectId,
          before,
          after,
          getGizmoActionLabel(mode),
        ),
      );
      syncFromScene(objectId, true);
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleCommitVerticesTransform = useCallback(
    (
      objectId: EntityId,
      before: Map<EntityId, Vec3>,
      after: Map<EntityId, Vec3>,
      mode: GizmoMode,
    ) => {
      clearModelingUiState();
      history.execute(
        new TransformVerticesCommand(
          scene,
          objectId,
          before,
          after,
          getGizmoActionLabel(mode),
        ),
      );
      syncFromScene(objectId, true);
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleSetObjectTransformAxis = useCallback(
    (
      objectId: EntityId,
      kind: 'position' | 'rotationDeg' | 'scale',
      axis: 'x' | 'y' | 'z',
      value: number,
    ) => {
      const obj = scene.getObject(objectId);
      if (!obj) return;
      clearModelingUiState();
      const before: TransformSnapshot = {
        position: { ...obj.transform.position },
        rotation: { ...obj.transform.rotation },
        scale: { ...obj.transform.scale },
      };
      const after: TransformSnapshot = {
        position: { ...obj.transform.position },
        rotation: { ...obj.transform.rotation },
        scale: { ...obj.transform.scale },
      };
      let label = 'Трансформация';
      if (kind === 'position') {
        after.position[axis] = value;
        label = 'Позиция';
      } else if (kind === 'rotationDeg') {
        after.rotation[axis] = (value * Math.PI) / 180;
        label = 'Поворот';
      } else {
        after.scale[axis] = value;
        label = 'Масштаб';
      }
      history.execute(new TransformObjectCommand(scene, objectId, before, after, label));
      syncFromScene(objectId, true);
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleUpdateObjectParams = useCallback(
    (objectId: EntityId, nextParams: PrimitiveParams) => {
      const obj = scene.getObject(objectId);
      if (!obj || obj.isGroup) return;
      clearModelingUiState();
      history.execute(new UpdateObjectParamsCommand(scene, objectId, nextParams));
      syncFromScene(objectId, false);
    },
    [scene, history, syncFromScene, clearModelingUiState],
  );

  const handleUpdateObjectMaterial = useCallback(
    (objectId: EntityId, patch: MaterialUpdatePatch) => {
      const obj = scene.getObject(objectId);
      if (!obj || obj.isGroup) return;
      const nextMat = cloneMaterial(obj.material);
      if (patch.baseColor) nextMat.baseColor = [...patch.baseColor];
      if (patch.roughness !== undefined) nextMat.roughness = patch.roughness;
      if (patch.metallic !== undefined) nextMat.metallic = patch.metallic;
      if (patch.texturePreset !== undefined) nextMat.texturePreset = patch.texturePreset;
      if (patch.textureScale !== undefined) nextMat.textureScale = patch.textureScale;

      const label = patch.texturePreset !== undefined ? 'Текстура' : 'Материал';
      history.execute(new UpdateObjectMaterialCommand(scene, objectId, nextMat, label));
      syncFromScene(objectId, true);
    },
    [scene, history, syncFromScene],
  );

  const handleRunModelingOperation = useCallback(
    (op: ModelingOperationType) => {
      if (selection.selectedObjectId === null) return;
      if (selection.mode === 'object' && op !== 'close') {
        return;
      }
      const obj = scene.getObject(selection.selectedObjectId);
      if (!obj || !obj.mesh) return;

      const beforeMesh = obj.mesh.captureSnapshot();
      const beforeSelection = snapshotSelection(selection);
      const paramCfg =
        op === 'extrude' || op === 'inset' || op === 'bevel' || op === 'loopCut'
          ? PARAM_OP_CONFIG[op]
          : null;

      const result = runModelingToolOnMesh(
        op,
        obj.mesh,
        selection,
        paramCfg?.defaultParam,
      );

      if (!result.applied) {
        obj.mesh.restoreSnapshot(beforeMesh);
        setModelingFeedback(result.message ?? 'Невозможно применить операцию.');
        return;
      }

      setModelingFeedback(null);
      const afterMesh = obj.mesh.captureSnapshot();
      const keepObjectMode = op === 'close' && selection.mode === 'object';
      const afterSelection: SelectionSnapshot = keepObjectMode
        ? {
            mode: 'object',
            selectedObjectId: obj.id,
            selectedVertexIds: [],
            selectedEdgeIds: [],
            selectedFaceIds: [],
          }
        : {
            mode: result.nextSelectionMode ?? selection.mode,
            selectedObjectId: obj.id,
            selectedVertexIds: result.selectedVertexIds,
            selectedEdgeIds: result.selectedEdgeIds,
            selectedFaceIds: result.selectedFaceIds,
          };

      const cmd = new ModifyMeshCommand(
        scene,
        obj.id,
        beforeMesh,
        afterMesh,
        beforeSelection,
        afterSelection,
        getModelingActionLabel(op),
        restoreSelectionFromSnapshot,
      );
      history.execute(cmd);
      syncFromScene(obj.id, true);

      if (paramCfg && (op === 'extrude' || op === 'inset' || op === 'bevel' || op === 'loopCut')) {
        activeOpSessionRef.current = {
          type: op,
          objectId: obj.id,
          beforeMesh,
          beforeSelection,
          command: cmd,
        };
        setActiveOpUi({
          type: op,
          label: paramCfg.label,
          paramLabel: paramCfg.paramLabel,
          param: paramCfg.defaultParam,
          min: paramCfg.min,
          max: paramCfg.max,
          step: paramCfg.step,
        });
      } else {
        activeOpSessionRef.current = null;
        setActiveOpUi(null);
      }
    },
    [scene, history, selection, syncFromScene, restoreSelectionFromSnapshot],
  );

  const handleAdjustModelingOperation = useCallback(
    (nextParam: number) => {
      const session = activeOpSessionRef.current;
      if (!session) return;
      const obj = scene.getObject(session.objectId);
      if (!obj || !obj.mesh) return;

      obj.mesh.restoreSnapshot(session.beforeMesh);
      const baseSel = selectionFromSnapshot(session.beforeSelection);
      const result = runModelingToolOnMesh(session.type, obj.mesh, baseSel, nextParam);

      if (!result.applied) {
        obj.mesh.restoreSnapshot(session.beforeMesh);
        return;
      }

      const afterMesh = obj.mesh.captureSnapshot();
      const afterSelection: SelectionSnapshot = {
        mode: result.nextSelectionMode ?? session.beforeSelection.mode,
        selectedObjectId: obj.id,
        selectedVertexIds: result.selectedVertexIds,
        selectedEdgeIds: result.selectedEdgeIds,
        selectedFaceIds: result.selectedFaceIds,
      };

      session.command.updateAfterState(afterMesh, afterSelection);
      syncFromScene(obj.id, true);
      setActiveOpUi((prev) => (prev ? { ...prev, param: nextParam } : null));
    },
    [scene, syncFromScene],
  );

  const dispatchCameraCommand = useCallback(
    (kind: CameraCommand['kind'], preset?: CameraViewPreset) => {
      cameraCmdSeqRef.current += 1;
      setCameraCommand({ seq: cameraCmdSeqRef.current, kind, preset });
    },
    [],
  );

  const handleTogglePrimitives = useCallback(() => {
    setPrimitivesOpen((open) => {
      const next = !open;
      if (next && !isDesktop) {
        setOutlinerOpen(false);
        setGridMenuOpen(false);
        setMenuOpen(false);
        setViewsOpen(false);
        setSnapMenuOpen(false);
      }
      return next;
    });
  }, [isDesktop]);

  const handleToggleOutliner = useCallback(() => {
    setOutlinerOpen((open) => {
      const next = !open;
      if (next && !isDesktop) {
        setPrimitivesOpen(false);
      }
      if (next && typeof window !== 'undefined' && window.innerWidth < 1280) {
        setGridMenuOpen(false);
        setMenuOpen(false);
        setViewsOpen(false);
        setSnapMenuOpen(false);
      }
      return next;
    });
  }, [isDesktop]);

  const handleOpenGridMenu = useCallback(() => {
    setGridMenuOpen(true);
    setMenuOpen(false);
    setViewsOpen(false);
    setSnapMenuOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setOutlinerOpen(false);
    }
  }, []);

  const handleCloseGridMenu = useCallback(() => {
    setGridMenuOpen(false);
  }, []);

  const handleToggleMenu = useCallback(() => {
    setMenuOpen((prev) => {
      const next = !prev;
      if (next) {
        setGridMenuOpen(false);
        setViewsOpen(false);
        setSnapMenuOpen(false);
        setPrimitivesOpen(false);
      }
      return next;
    });
  }, []);

  const handleToggleViews = useCallback(() => {
    setViewsOpen((prev) => {
      const next = !prev;
      if (next) {
        setGridMenuOpen(false);
        setMenuOpen(false);
        setSnapMenuOpen(false);
        if (typeof window !== 'undefined' && window.innerWidth < 1280) {
          setOutlinerOpen(false);
        }
      }
      return next;
    });
  }, []);

  const handleToggleSnapMenu = useCallback(() => {
    setSnapMenuOpen((prev) => {
      const next = !prev;
      if (next) {
        setGridMenuOpen(false);
        setMenuOpen(false);
        setViewsOpen(false);
        if (
          typeof window !== 'undefined' &&
          window.innerWidth < 1280 &&
          window.innerHeight < 520
        ) {
          setOutlinerOpen(false);
        }
      }
      return next;
    });
  }, []);

  const handleSelectViewPreset = useCallback(
    (preset: CameraViewPreset) => {
      const info = getViewPresetInfo(preset);
      setActiveView(preset);
      setProjectionMode(info.projection);
      dispatchCameraCommand('preset', preset);
    },
    [dispatchCameraCommand],
  );

  const handleAlignToSection = useCallback(() => {
    setActiveView('section');
    setProjectionMode('ortho');
    dispatchCameraCommand('alignSection');
  }, [dispatchCameraCommand]);

  const handleCycleViewPreset = useCallback(
    (direction: 'next' | 'prev') => {
      const nextPreset = cycleViewPreset(activeView, direction);
      handleSelectViewPreset(nextPreset);
    },
    [activeView, handleSelectViewPreset],
  );

  const handleFocusObjectCenter = useCallback(() => {
    dispatchCameraCommand('focusObject');
  }, [dispatchCameraCommand]);

  const handleToggleCameraLock = useCallback(() => {
    setCameraLockedToObject((prev) => {
      const next = !prev;
      if (next) {
        dispatchCameraCommand('focusObject');
      }
      return next;
    });
  }, [dispatchCameraCommand]);

  const handleResetCamera = useCallback(() => {
    setActiveView('perspective');
    setProjectionMode('perspective');
    setCameraLockedToObject(false);
    dispatchCameraCommand('reset');
  }, [dispatchCameraCommand]);

  const handleToggleSectionEnabled = useCallback(() => {
    setSectionPlane((prev) => {
      const nextEnabled = !prev.enabled;
      if (nextEnabled) {
        const selObj =
          selection.selectedObjectId !== null
            ? scene.getObject(selection.selectedObjectId)
            : undefined;
        const info = computeObjectWorldCenterAndRadius(selObj);
        return {
          ...prev,
          enabled: true,
          drawMode: false,
          point: info ? { ...info.center } : prev.point,
        };
      }
      return { ...prev, enabled: false, drawMode: false };
    });
  }, [scene, selection.selectedObjectId]);

  const handleSelectSectionAxis = useCallback(
    (axis: 'x' | 'y' | 'z') => {
      const selObj =
        selection.selectedObjectId !== null
          ? scene.getObject(selection.selectedObjectId)
          : undefined;
      const info = computeObjectWorldCenterAndRadius(selObj);
      setSectionPlane((prev) => ({
        ...setSectionAxis(prev, axis, prev.enabled ? undefined : info?.center),
        enabled: true,
      }));
    },
    [scene, selection.selectedObjectId],
  );

  const handleFlipSection = useCallback(() => {
    setSectionPlane((prev) => flipSectionPlane(prev));
  }, []);

  const handleSectionOffsetChange = useCallback((offset: number) => {
    setSectionPlane((prev) => ({
      ...setSectionOffset(prev, offset),
      enabled: true,
    }));
  }, []);

  const handleSectionAnglesChange = useCallback((yawDeg: number, pitchDeg: number) => {
    setSectionPlane((prev) => ({
      ...setSectionTiltAngles(prev, yawDeg, pitchDeg),
      enabled: true,
    }));
  }, []);

  const handleToggleShowSectionPlane = useCallback(() => {
    setSectionPlane((prev) => ({ ...prev, showPlane: !prev.showPlane }));
  }, []);

  const handleToggleSectionDrawMode = useCallback(() => {
    setSectionPlane((prev) => {
      const nextDraw = !prev.drawMode;
      if (nextDraw) {
        setViewsOpen(false);
        setMenuOpen(false);
        setGridMenuOpen(false);
        setSnapMenuOpen(false);
      }
      return { ...prev, drawMode: nextDraw };
    });
  }, []);

  const handleCreateNewProject = useCallback(() => {
    clearModelingUiState();
    scene.clear();
    history.clear();
    const cube = scene.createPrimitiveObject('cube', [0, 0, 0]);
    scene.addObject(cube);
    clearAutosaveDraft();
    setAutosaveDraft(null);
    setProjectName(DEFAULT_PROJECT_NAME);
    setLastSavedAt(null);
    setIsDirty(false);
    setSectionPlane(createDefaultSectionPlane());
    setActiveView('perspective');
    setProjectionMode('perspective');
    setCameraLockedToObject(false);
    suppressDirtyRef.current = true;
    syncFromScene(cube.id);
    dispatchCameraCommand('reset');
    showToast('Создан новый проект');
  }, [clearModelingUiState, scene, history, syncFromScene, dispatchCameraCommand, showToast]);

  const persistProjectWithName = useCallback(
    (name: string, download = true) => {
      const cleaned = name.trim() || DEFAULT_PROJECT_NAME;
      const savedAt = new Date().toISOString();
      const json = stringifySceneProject(scene, {
        projectName: cleaned,
        selectedObjectId: selection.selectedObjectId,
        savedAt,
      });
      if (download) {
        downloadTextFile(
          json,
          sanitizeFileName(cleaned, PROJECT_FILE_EXTENSION),
          'application/json;charset=utf-8',
        );
      }
      const nextRecents = pushRecentProject({
        name: cleaned,
        savedAt,
        objectCount: scene.getAllObjects().length,
        json,
      });
      setRecentProjects(nextRecents);
      clearAutosaveDraft();
      setAutosaveDraft(null);
      setProjectName(cleaned);
      setLastSavedAt(savedAt);
      setIsDirty(false);
      showToast(`Сохранено: ${cleaned}`);
    },
    [scene, selection.selectedObjectId, showToast],
  );

  const handleSaveProject = useCallback(() => {
    persistProjectWithName(projectName, true);
  }, [persistProjectWithName, projectName]);

  const handleSaveProjectAs = useCallback(
    (nextName: string) => {
      persistProjectWithName(nextName, true);
    },
    [persistProjectWithName],
  );

  const loadProjectJsonString = useCallback(
    (json: string, fallbackName?: string, sourceLabel = 'Проект открыт') => {
      const res = deserializeSceneProject(json, scene);
      if (!res.ok) {
        showToast(res.error, 'error');
        return false;
      }
      clearModelingUiState();
      history.clear();
      const resolvedName = res.projectName || fallbackName || DEFAULT_PROJECT_NAME;
      setProjectName(resolvedName);
      setLastSavedAt(res.savedAt);
      setIsDirty(false);
      suppressDirtyRef.current = true;
      syncFromScene(res.selectedObjectId);
      dispatchCameraCommand('reset');
      showToast(`${sourceLabel}: ${resolvedName}`);
      return true;
    },
    [scene, history, clearModelingUiState, syncFromScene, dispatchCameraCommand, showToast],
  );

  const handleOpenProjectFile = useCallback(() => {
    openFileInputRef.current?.click();
  }, []);

  const handleOpenFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        loadProjectJsonString(text, stripFileExtension(file.name), 'Открыт проект');
      } catch {
        showToast('Не удалось прочитать файл проекта.', 'error');
      }
    },
    [loadProjectJsonString, showToast],
  );

  const handleOpenRecentProject = useCallback(
    (entry: RecentProjectEntry) => {
      loadProjectJsonString(entry.json, entry.name, 'Открыт');
    },
    [loadProjectJsonString],
  );

  const handleRestoreAutosave = useCallback(() => {
    if (!autosaveDraft) return;
    const ok = loadProjectJsonString(autosaveDraft.json, autosaveDraft.projectName, 'Восстановлен черновик');
    if (ok) {
      setIsDirty(true);
    }
  }, [autosaveDraft, loadProjectJsonString]);

  const handleImportFile = useCallback(() => {
    importFileInputRef.current?.click();
  }, []);

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const lower = file.name.toLowerCase();
      const baseName = stripFileExtension(file.name) || 'Импорт';
      try {
        if (lower.endsWith('.obj')) {
          const text = await file.text();
          const parts = importObjToMeshes(text, baseName);
          if (parts.length === 0) {
            showToast('В OBJ-файле не найдена геометрия.', 'error');
            return;
          }
          let lastId: EntityId | null = null;
          for (const part of parts) {
            const obj = scene.createCustomObject(part.name, part.mesh);
            history.execute(new AddObjectCommand(scene, obj));
            lastId = obj.id;
          }
          syncFromScene(lastId);
          dispatchCameraCommand('focusObject');
          showToast(`Импортировано объектов: ${parts.length}`);
        } else if (lower.endsWith('.stl')) {
          const buffer = await file.arrayBuffer();
          const part = importStlToMesh(new Uint8Array(buffer), baseName);
          if (!part) {
            showToast('Не удалось распознать STL-модель.', 'error');
            return;
          }
          const obj = scene.createCustomObject(part.name, part.mesh);
          history.execute(new AddObjectCommand(scene, obj));
          syncFromScene(obj.id);
          dispatchCameraCommand('focusObject');
          showToast(`Импортирован STL: ${part.name}`);
        } else if (lower.endsWith('.f3d') || lower.endsWith('.json')) {
          const text = await file.text();
          const merged = mergeProjectIntoScene(text, scene);
          if (!merged.ok) {
            showToast(merged.error, 'error');
            return;
          }
          if (merged.rootObjects.length === 0) {
            showToast('В выбранном проекте нет объектов.', 'error');
            return;
          }
          let lastId: EntityId | null = null;
          for (const rootObj of merged.rootObjects) {
            history.execute(new AddObjectCommand(scene, rootObj));
            lastId = rootObj.id;
          }
          syncFromScene(lastId);
          showToast(`Импортировано из проекта: ${merged.rootObjects.length}`);
        } else {
          showToast('Поддерживаются форматы .obj, .stl, .f3d и .json.', 'error');
        }
      } catch {
        showToast('Ошибка при импорте файла.', 'error');
      }
    },
    [scene, history, syncFromScene, dispatchCameraCommand, showToast],
  );

  const handleExportFormat = useCallback(
    (format: ExportFormat | 'f3d') => {
      if (format === 'f3d') {
        persistProjectWithName(projectName, true);
        return;
      }
      const visibleCount = scene
        .getAllObjects()
        .filter((o) => !o.isGroup && o.mesh !== null && o.isEffectivelyVisible()).length;
      if (visibleCount === 0) {
        showToast('Нет видимых объектов для экспорта.', 'error');
        return;
      }
      try {
        if (format === 'obj') {
          const content = exportSceneToObj(scene);
          downloadTextFile(content, sanitizeFileName(projectName, '.obj'), 'text/plain;charset=utf-8');
          showToast('Экспортирован OBJ');
        } else if (format === 'stl') {
          const bytes = exportSceneToStlBinary(scene);
          downloadBinaryFile(bytes, sanitizeFileName(projectName, '.stl'), 'model/stl');
          showToast('Экспортирован STL');
        } else if (format === 'gltf') {
          const content = exportSceneToGltf(scene);
          downloadTextFile(content, sanitizeFileName(projectName, '.gltf'), 'model/gltf+json');
          showToast('Экспортирован glTF 2.0');
        }
      } catch {
        showToast('Не удалось выполнить экспорт.', 'error');
      }
    },
    [persistProjectWithName, projectName, scene, showToast],
  );

  const handleDuplicateSelected = useCallback(() => {
    if (selection.selectedObjectId === null) return;
    const source = scene.getObject(selection.selectedObjectId);
    if (!source) return;
    const parentId = source.parent && source.parent.id !== 0 ? source.parent.id : null;
    const copy = cloneSceneObjectTree(source, {
      nameSuffix: '(копия)',
      offset: { x: 1.2, y: 0, z: 0.6 },
    });
    clearModelingUiState();
    history.execute(new AddObjectCommand(scene, copy, parentId));
    syncFromScene(copy.id);
    showToast(`Продублировано: ${copy.name}`);
  }, [selection.selectedObjectId, scene, clearModelingUiState, history, syncFromScene, showToast]);

  const handleCopyToClipboard = useCallback(() => {
    if (selection.selectedObjectId === null) return;
    const source = scene.getObject(selection.selectedObjectId);
    if (!source) return;
    clipboardSnapshotRef.current = createClipboardSnapshot(source);
    setClipboardName(source.name);
    showToast(`Скопировано: ${source.name}`);
  }, [selection.selectedObjectId, scene, showToast]);

  const handlePasteFromClipboard = useCallback(() => {
    const snap = clipboardSnapshotRef.current;
    if (!snap) return;
    const pasted = instantiateClipboardSnapshot(snap, { x: 1.2, y: 0, z: 0.6 });
    clearModelingUiState();
    history.execute(new AddObjectCommand(scene, pasted));
    syncFromScene(pasted.id);
    showToast(`Вставлено: ${pasted.name}`);
  }, [scene, clearModelingUiState, history, syncFromScene, showToast]);

  const handleOpenCopyDialog = useCallback(
    (tab: CopyDialogTab) => {
      if (selection.selectedObjectId === null) {
        showToast('Сначала выберите объект', 'error');
        return;
      }
      setCopyDialogTab(tab);
    },
    [selection.selectedObjectId, showToast],
  );

  const handleApplyCopyOffset = useCallback(
    (options: CopyWithOffsetOptions) => {
      if (selection.selectedObjectId === null) return;
      const source = scene.getObject(selection.selectedObjectId);
      if (!source) return;
      const parentId = source.parent && source.parent.id !== 0 ? source.parent.id : null;
      const copies: SceneObject[] = [];
      for (let i = 1; i <= options.count; i++) {
        copies.push(
          cloneSceneObjectTree(source, {
            name: options.count === 1 ? `${source.name} (копия)` : `${source.name} #${i + 1}`,
            offset: {
              x: options.offsetX * i,
              y: options.offsetY * i,
              z: options.offsetZ * i,
            },
          }),
        );
      }
      clearModelingUiState();
      history.execute(
        new AddObjectsBatchCommand(
          scene,
          copies,
          parentId,
          `Копирование со сдвигом (${copies.length})`,
        ),
      );
      let focusId = copies[copies.length - 1]?.id ?? source.id;
      if (options.groupResult && copies.length > 0) {
        const grpCmd = new CreateGroupCommand(
          scene,
          `${source.name} (копии)`,
          copies.map((c) => c.id),
        );
        history.execute(grpCmd);
        focusId = grpCmd.groupId;
      }
      setCopyDialogTab(null);
      syncFromScene(focusId);
      showToast(`Создано копий: ${copies.length}`);
    },
    [selection.selectedObjectId, scene, clearModelingUiState, history, syncFromScene, showToast],
  );

  const handleApplyMirror = useCallback(
    (options: MirrorOptions) => {
      if (selection.selectedObjectId === null) return;
      const source = scene.getObject(selection.selectedObjectId);
      if (!source) return;
      const parentId = source.parent && source.parent.id !== 0 ? source.parent.id : null;
      const planeCoord = resolveMirrorPlaneCoord(source.transform.position, options);
      clearModelingUiState();
      if (options.mirrorCopy) {
        const copy = createMirroredObjectCopy(source, options.axis, planeCoord);
        history.execute(new AddObjectCommand(scene, copy, parentId));
        setCopyDialogTab(null);
        syncFromScene(copy.id);
        showToast(`Создана зеркальная копия (${options.axis.toUpperCase()})`);
      } else {
        history.execute(
          new MirrorObjectInPlaceCommand(scene, source.id, options.axis, planeCoord),
        );
        setCopyDialogTab(null);
        syncFromScene(source.id, true);
        showToast(`Отражено по оси ${options.axis.toUpperCase()}`);
      }
    },
    [selection.selectedObjectId, scene, clearModelingUiState, history, syncFromScene, showToast],
  );

  const handleApplyMultiply = useCallback(
    (options: MultiplyOptions) => {
      if (selection.selectedObjectId === null) return;
      const source = scene.getObject(selection.selectedObjectId);
      if (!source) return;
      const parentId = source.parent && source.parent.id !== 0 ? source.parent.id : null;
      const copies = buildMultipliedObjects(source, options);
      if (copies.length === 0) return;
      clearModelingUiState();
      history.execute(
        new AddObjectsBatchCommand(
          scene,
          copies,
          parentId,
          `Тиражирование (${copies.length})`,
        ),
      );
      let focusId = copies[copies.length - 1].id;
      if (options.groupResult) {
        const grpCmd = new CreateGroupCommand(
          scene,
          `${source.name} (массив)`,
          [source.id, ...copies.map((c) => c.id)],
        );
        history.execute(grpCmd);
        focusId = grpCmd.groupId;
      }
      setCopyDialogTab(null);
      syncFromScene(focusId);
      showToast(`Тиражировано: +${copies.length} об.`);
    },
    [selection.selectedObjectId, scene, clearModelingUiState, history, syncFromScene, showToast],
  );

  // Archicad-style desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'c' && !e.shiftKey && !e.altKey) {
        if (selection.selectedObjectId !== null) {
          e.preventDefault();
          handleCopyToClipboard();
        }
      } else if (key === 'v' && !e.shiftKey && !e.altKey) {
        if (clipboardSnapshotRef.current) {
          e.preventDefault();
          handlePasteFromClipboard();
        }
      } else if (key === 'd' && !e.shiftKey && !e.altKey) {
        if (selection.selectedObjectId !== null) {
          e.preventDefault();
          handleDuplicateSelected();
        }
      } else if (key === 'm' && !e.shiftKey && !e.altKey) {
        if (selection.selectedObjectId !== null) {
          e.preventDefault();
          setCopyDialogTab('mirror');
        }
      } else if (key === 'u' && !e.shiftKey && !e.altKey) {
        if (selection.selectedObjectId !== null) {
          e.preventDefault();
          setCopyDialogTab('multiply');
        }
      } else if (key === 'z' && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selection.selectedObjectId,
    handleCopyToClipboard,
    handlePasteFromClipboard,
    handleDuplicateSelected,
    handleUndo,
    handleRedo,
  ]);

  const handleShowAllObjects = useCallback(() => {
    const hidden = scene.getAllObjects().filter((o) => !o.visible);
    if (hidden.length === 0) return;
    for (const obj of hidden) {
      history.execute(new ToggleVisibilityCommand(scene, obj.id, true));
    }
    syncFromScene(selection.selectedObjectId, true);
    showToast(`Показано объектов: ${hidden.length}`);
  }, [scene, history, syncFromScene, selection.selectedObjectId, showToast]);

  const handleResetSettings = useCallback(() => {
    setTransformSpace('auto');
    setGizmoSizeScale(1.0);
    setCameraSensitivity(1.0);
    setAutosaveEnabled(true);
    setShowGrid(true);
    setShowAxes(true);
    setSnapSettings(DEFAULT_SNAP_SETTINGS);
    showToast('Настройки сброшены');
  }, [showToast]);

  const handleCheckUpdate = useCallback(async () => {
    setUpdateStatus({ state: 'checking' });
    const result = await checkForAppUpdate(APP_VERSION, UPDATE_CHECK_URL);
    setUpdateStatus(result);
  }, []);

  const handleCycleTransformSpace = useCallback(() => {
    setTransformSpace((prev) =>
      prev === 'auto' ? 'local' : prev === 'local' ? 'world' : 'auto',
    );
  }, []);

  const handleToggleSnapEnabled = useCallback(() => {
    setSnapSettings((prev) => ({ ...prev, enabled: !prev.enabled }));
  }, []);

  const handleToggleSnapType = useCallback((type: SnapType) => {
    setSnapSettings((prev) => ({
      ...prev,
      types: {
        ...prev.types,
        [type]: !prev.types[type],
      },
    }));
  }, []);

  const handleSetAllSnapTypes = useCallback((enabled: boolean) => {
    setSnapSettings((prev) => ({
      ...prev,
      types: {
        vertex: enabled,
        midpoint: enabled,
        center: enabled,
        edge: enabled,
        face: enabled,
        grid: enabled,
      },
    }));
  }, []);

  const handleUpdateSnapStep = useCallback(
    (field: 'gridStep' | 'angleStepDeg' | 'scaleStep', value: number) => {
      setSnapSettings((prev) => ({
        ...prev,
        [field]: value,
      }));
    },
    [],
  );

  const handleGridStepChange = useCallback((step: number) => {
    setSnapSettings((prev) => ({
      ...prev,
      gridStep: step,
    }));
  }, []);

  const handleGizmoModeChange = useCallback((mode: GizmoMode) => {
    setGizmoMode(mode);
    setMoveWholeObject(false);
  }, []);

  const handleToggleMoveWholeObject = useCallback(() => {
    setMoveWholeObject((prev) => {
      const next = !prev;
      if (next) {
        setGizmoMode('translate');
      }
      return next;
    });
  }, []);

  const selectedObj =
    selection.selectedObjectId !== null ? scene.getObject(selection.selectedObjectId) : undefined;
  const selectedTransform: SelectedTransformValues | null = selectedObj
    ? {
        position: [
          selectedObj.transform.position.x,
          selectedObj.transform.position.y,
          selectedObj.transform.position.z,
        ],
        rotationDeg: [
          (selectedObj.transform.rotation.x * 180) / Math.PI,
          (selectedObj.transform.rotation.y * 180) / Math.PI,
          (selectedObj.transform.rotation.z * 180) / Math.PI,
        ],
        scale: [
          selectedObj.transform.scale.x,
          selectedObj.transform.scale.y,
          selectedObj.transform.scale.z,
        ],
      }
    : null;
  const selectedSubCount =
    selection.mode === 'vertex'
      ? selection.selectedVertexIds.size
      : selection.mode === 'edge'
        ? selection.selectedEdgeIds.size
        : selection.mode === 'face'
          ? selection.selectedFaceIds.size
          : 0;

  const resolvedSpace = resolveTransformSpace(transformSpace, gizmoMode);
  const hudProfileKind = getLayoutProfileKind(viewportSize.width);
  const hudProfile = hudLayout[hudProfileKind];
  const hudViewport: HudViewportMetrics = {
    width: viewportSize.width,
    height: viewportSize.height,
    insets: {
      top: safeInsets.top + hudProfile.extraTopOffset,
      bottom: safeInsets.bottom + hudProfile.extraBottomOffset,
      left: safeInsets.left,
      right: safeInsets.right,
    },
  };

  const handleHudMoveCommit = useCallback(
    (blockId: HudBlockId, xNorm: number, yNorm: number) => {
      setHudLayout((prev) =>
        updateHudBlockPosition(prev, hudProfileKind, blockId, xNorm, yNorm),
      );
    },
    [hudProfileKind],
  );

  const handleHudToggleBlockVisible = useCallback(
    (blockId: HudBlockId, visible: boolean) => {
      setHudLayout((prev) =>
        setHudBlockVisible(prev, hudProfileKind, blockId, visible),
      );
    },
    [hudProfileKind],
  );

  const handleHudRemoveBlock = useCallback(
    (blockId: HudBlockId) => {
      setHudLayout((prev) =>
        setHudBlockVisible(prev, hudProfileKind, blockId, false),
      );
    },
    [hudProfileKind],
  );

  const handleHudResetBlock = useCallback(
    (blockId: HudBlockId) => {
      setHudLayout((prev) => resetHudBlockPlacement(prev, hudProfileKind, blockId));
    },
    [hudProfileKind],
  );

  const handleHudUpdateOptions = useCallback(
    (
      patch: Partial<
        Pick<HudLayoutProfile, 'extraTopOffset' | 'extraBottomOffset' | 'snapToGrid'>
      >,
    ) => {
      setHudLayout((prev) => updateHudProfileOptions(prev, hudProfileKind, patch));
    },
    [hudProfileKind],
  );

  const handleHudResetProfile = useCallback(() => {
    setHudLayout((prev) => resetHudProfile(prev, hudProfileKind));
    showToast('Раскладка сброшена');
  }, [hudProfileKind, showToast]);

  const handleStartHudEditMode = useCallback(() => {
    setGridMenuOpen(false);
    setViewsOpen(false);
    setSnapMenuOpen(false);
    setPrimitivesOpen(false);
    if (hudProfileKind === 'mobile') {
      setOutlinerOpen(false);
    }
    setHudEditMode(true);
  }, [hudProfileKind]);

  void resolvedSpace;

  const sceneInfo: SceneInfoSummary = {
    projectName,
    isDirty,
    lastSavedAt,
    objectCount: objects.filter((o) => !o.isGroup).length,
    groupCount: objects.filter((o) => o.isGroup).length,
    vertexCount: objects.reduce((sum, o) => sum + o.vertexCount, 0),
    edgeCount: objects.reduce((sum, o) => sum + o.edgeCount, 0),
    faceCount: objects.reduce((sum, o) => sum + o.faceCount, 0),
    triangleCount: objects.reduce((sum, o) => sum + o.triangleCount, 0),
    hiddenCount: objects.filter((o) => !o.visible).length,
  };

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-[#141518]"
      data-object-count={objects.length}
      data-shading-mode={shadingMode}
      data-selection-mode={selection.mode}
      data-gizmo-mode={gizmoMode}
      data-move-whole-object={moveWholeObject ? 'true' : 'false'}
      data-grid-step={snapSettings.gridStep}
      data-transform-space={transformSpace}
      data-resolved-space={resolvedSpace}
      data-snap-enabled={snapSettings.enabled ? 'true' : 'false'}
      data-sub-selected={selectedSubCount}
      data-active-operation={activeOpUi?.type ?? ''}
      data-projection-mode={projectionMode}
      data-active-view={activeView ?? ''}
      data-camera-locked={cameraLockedToObject ? 'true' : 'false'}
      data-section-enabled={sectionPlane.enabled ? 'true' : 'false'}
      data-section-draw={sectionPlane.drawMode ? 'true' : 'false'}
    >
      <ViewportCanvas
        scene={scene}
        sceneRevision={sceneRevision}
        shadingMode={shadingMode}
        showGrid={showGrid}
        gridStep={snapSettings.gridStep}
        showAxes={showAxes}
        selection={selection}
        gizmoMode={gizmoMode}
        moveWholeObject={moveWholeObject}
        transformSpace={transformSpace}
        gizmoSizeScale={gizmoSizeScale}
        cameraSensitivity={cameraSensitivity}
        snapSettings={snapSettings}
        multiSelect={multiSelect}
        sectionPlane={sectionPlane}
        cameraLockedToObject={cameraLockedToObject}
        activeView={activeView}
        projectionMode={projectionMode}
        cameraCommand={cameraCommand}
        onSectionPlaneChange={setSectionPlane}
        onCycleViewPreset={handleCycleViewPreset}
        onStats={setStats}
        onPickObject={handleSelectObject}
        onPickElement={handlePickElement}
        onBoxSelectCommit={handleBoxSelectCommit}
        onCommitObjectTransform={handleCommitObjectTransform}
        onCommitVerticesTransform={handleCommitVerticesTransform}
      />

      {/* Hidden probe to measure real device env(safe-area-inset-*) values in px */}
      <div
        ref={safeAreaProbeRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 h-0 w-0 opacity-0"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
      />

      {/* Customizable HUD Block 1: Menu & Undo/Redo */}
      <HudEditableBlock
        id="menu"
        placement={hudProfile.blocks.menu}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <MenuUndoBlock
          menuOpen={menuOpen}
          canUndo={historyMeta.canUndo}
          canRedo={historyMeta.canRedo}
          undoLabel={historyMeta.undoLabel}
          redoLabel={historyMeta.redoLabel}
          onToggleMenu={handleToggleMenu}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
      </HudEditableBlock>

      {/* Customizable HUD Block 2: Shading mode */}
      <HudEditableBlock
        id="shading"
        placement={hudProfile.blocks.shading}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <ShadingModeBlock
          shadingMode={shadingMode}
          onShadingModeChange={setShadingMode}
        />
      </HudEditableBlock>

      {/* Customizable HUD Block 3: Viewport helpers */}
      <HudEditableBlock
        id="helpers"
        placement={hudProfile.blocks.helpers}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <ViewportHelpersBlock
          showGrid={showGrid}
          gridMenuOpen={gridMenuOpen}
          showAxes={showAxes}
          showDebug={showDebug}
          viewsOpen={viewsOpen}
          sectionActive={sectionPlane.enabled}
          cameraLocked={cameraLockedToObject}
          onToggleGrid={() => setShowGrid((v) => !v)}
          onOpenGridMenu={handleOpenGridMenu}
          onToggleAxes={() => setShowAxes((v) => !v)}
          onToggleDebug={() => setShowDebug((v) => !v)}
          onToggleViews={handleToggleViews}
        />
      </HudEditableBlock>

      {gridMenuOpen && !hudEditMode && (
        <GridStepPopover
          showGrid={showGrid}
          gridStep={snapSettings.gridStep}
          avoidOutliner={outlinerOpen}
          onToggleGrid={() => setShowGrid((v) => !v)}
          onCloseGridMenu={handleCloseGridMenu}
          onGridStepChange={handleGridStepChange}
        />
      )}

      {sectionPlane.drawMode && (
        <div
          role="status"
          data-testid="section-draw-banner"
          className="fixed left-1/2 top-[112px] z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-xl border border-[#38bdf8]/60 bg-[#0f172a]/95 px-3.5 py-2 text-xs font-medium text-[#e0f2fe] shadow-xl md:top-[68px]"
        >
          <span className="whitespace-nowrap">Проведите линию плоскости вида на экране</span>
          <button
            type="button"
            onClick={() => setSectionPlane((prev) => ({ ...prev, drawMode: false }))}
            className="rounded-md bg-white/10 px-2 py-1 text-[11px] font-semibold text-white hover:bg-white/20"
          >
            Отмена
          </button>
        </div>
      )}

      {/* Customizable HUD Block 4: Primitives (+) */}
      <HudEditableBlock
        id="primitives"
        placement={hudProfile.blocks.primitives}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        elevated={primitivesOpen}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <PrimitivesPanel
          isOpen={primitivesOpen}
          onToggleOpen={handleTogglePrimitives}
          onAddPrimitive={handleRequestAddPrimitive}
        />
      </HudEditableBlock>

      {/* Customizable HUD Block 5: Outliner (Объекты) */}
      <HudEditableBlock
        id="outliner"
        placement={hudProfile.blocks.outliner}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        elevated={outlinerOpen}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <OutlinerPanel
          isOpen={outlinerOpen}
          objects={objects}
          selectedObjectId={selection.selectedObjectId}
          selectionMode={selection.mode}
          selectedSubCount={selectedSubCount}
          selectedTransform={selectedTransform}
          onToggleOpen={handleToggleOutliner}
          onSelectObject={handleSelectObject}
          onToggleVisibility={handleToggleVisibility}
          onDeleteObject={handleDeleteObject}
          onRenameObject={handleRenameObject}
          onOpenCreateGroup={() => setCreateGroupOpen(true)}
          onUngroup={handleUngroup}
          onClearSubSelection={handleClearSubSelection}
          onSetObjectTransformAxis={handleSetObjectTransformAxis}
          onUpdateObjectParams={handleUpdateObjectParams}
          onUpdateObjectMaterial={handleUpdateObjectMaterial}
          hasClipboard={clipboardName !== null}
          onPasteClipboard={handlePasteFromClipboard}
          onOpenCopyDialog={handleOpenCopyDialog}
          onCloseObjectHoles={() => handleRunModelingOperation('close')}
        />
      </HudEditableBlock>

      {/* Customizable HUD Block 6: Polygonal Modeling Toolbar */}
      {((selectedObj !== undefined && !selectedObj.isGroup && selection.mode !== 'object') ||
        Boolean(modelingFeedback) ||
        hudEditMode) && (
        <HudEditableBlock
          id="modeling"
          placement={hudProfile.blocks.modeling}
          viewport={hudViewport}
          editMode={hudEditMode}
          snapToGrid={hudProfile.snapToGrid}
          isPreview={hudEditMode}
          onMoveCommit={handleHudMoveCommit}
          onRemove={handleHudRemoveBlock}
        >
          <ModelingToolbar
            selectionMode={selection.mode}
            selectedCount={selectedSubCount}
            hasTargetObject={selectedObj !== undefined && !selectedObj.isGroup}
            activeOperation={activeOpUi}
            feedbackMessage={modelingFeedback}
            previewInEditMode={hudEditMode}
            onRunOperation={handleRunModelingOperation}
            onAdjustOperation={handleAdjustModelingOperation}
            onDismissOperation={() => {
              activeOpSessionRef.current = null;
              setActiveOpUi(null);
            }}
            onDismissFeedback={() => setModelingFeedback(null)}
          />
        </HudEditableBlock>
      )}

      {/* Customizable HUD Block 7: Selection Mode Bar */}
      <HudEditableBlock
        id="selectionMode"
        placement={hudProfile.blocks.selectionMode}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <SelectionModeBlock
          selectionMode={selection.mode}
          multiSelect={multiSelect}
          onSelectionModeChange={handleSelectionModeChange}
          onToggleMultiSelect={() => setMultiSelect((v) => !v)}
        />
      </HudEditableBlock>

      {/* Customizable HUD Block 8: Transform & Snapping Tools */}
      <HudEditableBlock
        id="transformTools"
        placement={hudProfile.blocks.transformTools}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <TransformToolsBlock
          gizmoMode={gizmoMode}
          moveWholeObject={moveWholeObject}
          transformSpace={transformSpace}
          snapSettings={snapSettings}
          snapMenuOpen={snapMenuOpen}
          onGizmoModeChange={handleGizmoModeChange}
          onToggleMoveWholeObject={handleToggleMoveWholeObject}
          onCycleTransformSpace={handleCycleTransformSpace}
          onToggleSnapEnabled={handleToggleSnapEnabled}
          onToggleSnapMenu={handleToggleSnapMenu}
        />
      </HudEditableBlock>

      {snapMenuOpen && !hudEditMode && (
        <SnapMenuPopover
          snapSettings={snapSettings}
          onToggleSnapEnabled={handleToggleSnapEnabled}
          onCloseSnapMenu={() => setSnapMenuOpen(false)}
          onToggleSnapType={handleToggleSnapType}
          onSetAllSnapTypes={handleSetAllSnapTypes}
          onUpdateSnapStep={handleUpdateSnapStep}
        />
      )}

      {pendingPrimitive && (
        <CreatePrimitiveDialog
          primitiveType={pendingPrimitive}
          defaultName={scene.peekNextPrimitiveName(pendingPrimitive)}
          onCancel={() => setPendingPrimitive(null)}
          onConfirm={handleConfirmAddPrimitive}
        />
      )}

      {createGroupOpen && (
        <CreateGroupDialog
          objects={objects}
          defaultName={scene.peekNextGroupName()}
          initialSelectedIds={
            selection.selectedObjectId !== null ? [selection.selectedObjectId] : []
          }
          onCancel={() => setCreateGroupOpen(false)}
          onConfirm={handleConfirmCreateGroup}
        />
      )}

      {copyDialogTab !== null && selectedObj && (
        <CopyOperationsDialog
          initialTab={copyDialogTab}
          sourceName={selectedObj.name}
          sourcePosition={selectedObj.transform.position}
          hasClipboard={clipboardName !== null}
          clipboardName={clipboardName}
          onCancel={() => setCopyDialogTab(null)}
          onQuickDuplicate={() => {
            handleDuplicateSelected();
            setCopyDialogTab(null);
          }}
          onCopyToClipboard={() => {
            handleCopyToClipboard();
            setCopyDialogTab(null);
          }}
          onPasteFromClipboard={() => {
            handlePasteFromClipboard();
            setCopyDialogTab(null);
          }}
          onApplyCopyOffset={handleApplyCopyOffset}
          onApplyMirror={handleApplyMirror}
          onApplyMultiply={handleApplyMultiply}
        />
      )}

      {viewsOpen && !hudEditMode && (
        <ViewsSectionPanel
          activeView={activeView}
          projectionMode={projectionMode}
          cameraLockedToObject={cameraLockedToObject}
          hasSelectedObject={selectedObj !== undefined}
          sectionPlane={sectionPlane}
          avoidOutliner={outlinerOpen}
          onSelectViewPreset={handleSelectViewPreset}
          onAlignToSection={handleAlignToSection}
          onProjectionModeChange={setProjectionMode}
          onFocusObjectCenter={handleFocusObjectCenter}
          onToggleCameraLock={handleToggleCameraLock}
          onResetCamera={handleResetCamera}
          onToggleSectionEnabled={handleToggleSectionEnabled}
          onSelectSectionAxis={handleSelectSectionAxis}
          onFlipSection={handleFlipSection}
          onSectionOffsetChange={handleSectionOffsetChange}
          onSectionAnglesChange={handleSectionAnglesChange}
          onToggleShowSectionPlane={handleToggleShowSectionPlane}
          onToggleSectionDrawMode={handleToggleSectionDrawMode}
          onClose={() => setViewsOpen(false)}
        />
      )}

      {/* Hidden file inputs for Open and Import */}
      <input
        ref={openFileInputRef}
        type="file"
        accept=".f3d,.json,application/json"
        aria-hidden="true"
        tabIndex={-1}
        className="hidden"
        onChange={handleOpenFileChange}
      />
      <input
        ref={importFileInputRef}
        type="file"
        accept=".obj,.stl,.f3d,.json"
        aria-hidden="true"
        tabIndex={-1}
        className="hidden"
        onChange={handleImportFileChange}
      />

      <AppMenuDrawer
        isOpen={menuOpen}
        projectName={projectName}
        isDirty={isDirty}
        hasSelectedObject={selectedObj !== undefined}
        selectedObjectName={selectedObj?.name ?? null}
        sceneInfo={sceneInfo}
        recentProjects={recentProjects}
        hasAutosaveDraft={autosaveDraft !== null}
        autosaveSavedAt={autosaveDraft?.savedAt ?? null}
        updateStatus={updateStatus}
        settingsProps={{
          transformSpace,
          gizmoMode,
          gizmoSizeScale,
          cameraSensitivity,
          autosaveEnabled,
          onTransformSpaceChange: setTransformSpace,
          onGizmoSizeScaleChange: setGizmoSizeScale,
          onCameraSensitivityChange: setCameraSensitivity,
          onToggleAutosave: () => setAutosaveEnabled((v) => !v),
          onResetSettings: handleResetSettings,
        }}
        hudLayoutProps={{
          profileKind: hudProfileKind,
          profile: hudProfile,
          onStartEditMode: handleStartHudEditMode,
          onToggleBlockVisible: handleHudToggleBlockVisible,
          onResetBlock: handleHudResetBlock,
          onUpdateOptions: handleHudUpdateOptions,
          onResetProfile: handleHudResetProfile,
        }}
        onClose={() => setMenuOpen(false)}
        onCreateNewConfirmed={handleCreateNewProject}
        onOpenProjectFile={handleOpenProjectFile}
        onSaveProject={handleSaveProject}
        onSaveProjectAs={handleSaveProjectAs}
        onOpenRecentProject={handleOpenRecentProject}
        onRestoreAutosave={handleRestoreAutosave}
        onImportFile={handleImportFile}
        onExportFormat={handleExportFormat}
        hasClipboard={clipboardName !== null}
        clipboardName={clipboardName}
        onCopySelected={handleCopyToClipboard}
        onPasteClipboard={handlePasteFromClipboard}
        onDuplicateSelected={handleDuplicateSelected}
        onOpenCopyDialog={handleOpenCopyDialog}
        onDeleteSelected={() => {
          if (selection.selectedObjectId !== null) {
            handleDeleteObject(selection.selectedObjectId);
          }
        }}
        onFocusSelected={handleFocusObjectCenter}
        onShowAllObjects={handleShowAllObjects}
        onResetCamera={handleResetCamera}
        onCheckUpdate={handleCheckUpdate}
      />

      {/* Customizable HUD Block 9: Debug Overlay */}
      {(showDebug || hudEditMode) && (
        <HudEditableBlock
          id="debugOverlay"
          placement={hudProfile.blocks.debugOverlay}
          viewport={hudViewport}
          editMode={hudEditMode}
          snapToGrid={hudProfile.snapToGrid}
          isPreview={hudEditMode && !showDebug}
          onMoveCommit={handleHudMoveCommit}
          onRemove={handleHudRemoveBlock}
        >
          <DebugOverlay stats={stats} />
        </HudEditableBlock>
      )}

      {toast && (
        <div
          role="status"
          data-testid="app-toast"
          className={`pointer-events-none fixed left-1/2 top-[62px] z-50 -translate-x-1/2 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-2xl sm:top-[70px] ${
            toast.tone === 'error'
              ? 'border-[#ef4444]/50 bg-[#2a1618]/95 text-[#fecaca]'
              : 'border-white/15 bg-[#1b1d22]/95 text-[#edf0f5]'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Customizable HUD Block 10: Active View Badge */}
      <HudEditableBlock
        id="activeViewBadge"
        placement={hudProfile.blocks.activeViewBadge}
        viewport={hudViewport}
        editMode={hudEditMode}
        snapToGrid={hudProfile.snapToGrid}
        onMoveCommit={handleHudMoveCommit}
        onRemove={handleHudRemoveBlock}
      >
        <div
          data-testid="active-view-badge"
          aria-label={`Активный вид: ${formatActiveViewLabel(activeView, projectionMode)}`}
          className="pointer-events-none select-none whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium tracking-wide text-[#d4dae5]/85"
        >
          {formatActiveViewLabel(activeView, projectionMode)}
        </div>
      </HudEditableBlock>

      <HudLayoutOverlay
        active={hudEditMode}
        profileKind={hudProfileKind}
        profile={hudProfile}
        onToggleBlockVisible={handleHudToggleBlockVisible}
        onToggleSnapToGrid={() =>
          handleHudUpdateOptions({ snapToGrid: !hudProfile.snapToGrid })
        }
        onResetProfile={handleHudResetProfile}
        onDone={() => setHudEditMode(false)}
      />
    </main>
  );
}
