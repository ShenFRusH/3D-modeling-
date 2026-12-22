import { useCallback, useEffect, useRef, useState } from 'react';
import { CommandHistory } from './core/command/command';
import {
  ModifyMeshCommand,
  snapshotSelection,
  type SelectionSnapshot,
} from './core/command/modelingCommands';
import {
  AddObjectCommand,
  CreateGroupCommand,
  DeleteObjectCommand,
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
import type { RenderStats, ShadingMode } from './render/viewportRenderer';
import { CreateGroupDialog } from './ui/CreateGroupDialog';
import {
  CreatePrimitiveDialog,
  type CreatePrimitiveConfirmPayload,
} from './ui/CreatePrimitiveDialog';
import { DebugOverlay } from './ui/DebugOverlay';
import { ModeToolBar } from './ui/ModeToolBar';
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
import { SettingsPanel } from './ui/SettingsPanel';
import { Toolbar } from './ui/Toolbar';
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
  const [primitivesOpen, setPrimitivesOpen] = useState(false);
  const [outlinerOpen, setOutlinerOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 && window.innerHeight >= 560 : true,
  );

  const [shadingMode, setShadingMode] = useState<ShadingMode>('solid');
  const [showGrid, setShowGrid] = useState(true);
  const [gridMenuOpen, setGridMenuOpen] = useState(false);
  const [showAxes, setShowAxes] = useState(true);
  const [showDebug, setShowDebug] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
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
  const [transformSpace, setTransformSpace] = useState<TransformSpace>('auto');
  const [gizmoSizeScale, setGizmoSizeScale] = useState(1.0);
  const [cameraSensitivity, setCameraSensitivity] = useState(1.0);
  const [snapSettings, setSnapSettings] = useState<SnapSettings>(DEFAULT_SNAP_SETTINGS);
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);
  const [multiSelect, setMultiSelect] = useState(false);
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
    const handleResize = () => {
      const wide = window.innerWidth >= 1024 && window.innerHeight >= 560;
      setIsDesktop((prev) => {
        if (prev !== wide) {
          setOutlinerOpen(wide);
        }
        return wide;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const syncFromScene = useCallback(
    (preferredSelectedId?: EntityId | null, keepSubSelection = false) => {
      const nextObjects = scene.getObjectSummaries();
      setObjects(nextObjects);
      setSceneRevision((v) => v + 1);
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
        setShowSettings(false);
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
        setShowSettings(false);
        setViewsOpen(false);
        setSnapMenuOpen(false);
      }
      return next;
    });
  }, [isDesktop]);

  const handleOpenGridMenu = useCallback(() => {
    setGridMenuOpen(true);
    setShowSettings(false);
    setViewsOpen(false);
    setSnapMenuOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setOutlinerOpen(false);
    }
  }, []);

  const handleCloseGridMenu = useCallback(() => {
    setGridMenuOpen(false);
  }, []);

  const handleToggleSettings = useCallback(() => {
    setShowSettings((prev) => {
      const next = !prev;
      if (next) {
        setGridMenuOpen(false);
        setViewsOpen(false);
        setSnapMenuOpen(false);
        if (typeof window !== 'undefined' && window.innerWidth < 1280) {
          setOutlinerOpen(false);
        }
      }
      return next;
    });
  }, []);

  const handleToggleViews = useCallback(() => {
    setViewsOpen((prev) => {
      const next = !prev;
      if (next) {
        setGridMenuOpen(false);
        setShowSettings(false);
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
        setShowSettings(false);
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
        setShowSettings(false);
        setGridMenuOpen(false);
        setSnapMenuOpen(false);
      }
      return { ...prev, drawMode: nextDraw };
    });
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
  const showModelingBar =
    selectedObj !== undefined && !selectedObj.isGroup && selection.mode !== 'object';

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

      <Toolbar
        shadingMode={shadingMode}
        showGrid={showGrid}
        gridStep={snapSettings.gridStep}
        gridMenuOpen={gridMenuOpen}
        avoidOutliner={outlinerOpen}
        showAxes={showAxes}
        showDebug={showDebug}
        showSettings={showSettings}
        viewsOpen={viewsOpen}
        sectionActive={sectionPlane.enabled}
        cameraLocked={cameraLockedToObject}
        canUndo={historyMeta.canUndo}
        canRedo={historyMeta.canRedo}
        undoLabel={historyMeta.undoLabel}
        redoLabel={historyMeta.redoLabel}
        onShadingModeChange={setShadingMode}
        onToggleGrid={() => setShowGrid((v) => !v)}
        onOpenGridMenu={handleOpenGridMenu}
        onCloseGridMenu={handleCloseGridMenu}
        onGridStepChange={handleGridStepChange}
        onToggleAxes={() => setShowAxes((v) => !v)}
        onToggleDebug={() => setShowDebug((v) => !v)}
        onToggleSettings={handleToggleSettings}
        onToggleViews={handleToggleViews}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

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

      <PrimitivesPanel
        isOpen={primitivesOpen}
        onToggleOpen={handleTogglePrimitives}
        onAddPrimitive={handleRequestAddPrimitive}
      />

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
        onCloseObjectHoles={() => handleRunModelingOperation('close')}
      />

      <ModelingToolbar
        selectionMode={selection.mode}
        selectedCount={selectedSubCount}
        hasTargetObject={selectedObj !== undefined && !selectedObj.isGroup}
        activeOperation={activeOpUi}
        feedbackMessage={modelingFeedback}
        onRunOperation={handleRunModelingOperation}
        onAdjustOperation={handleAdjustModelingOperation}
        onDismissOperation={() => {
          activeOpSessionRef.current = null;
          setActiveOpUi(null);
        }}
        onDismissFeedback={() => setModelingFeedback(null)}
      />

      <ModeToolBar
        selectionMode={selection.mode}
        gizmoMode={gizmoMode}
        moveWholeObject={moveWholeObject}
        transformSpace={transformSpace}
        multiSelect={multiSelect}
        snapSettings={snapSettings}
        snapMenuOpen={snapMenuOpen}
        showModelingBar={showModelingBar}
        onSelectionModeChange={handleSelectionModeChange}
        onGizmoModeChange={handleGizmoModeChange}
        onToggleMoveWholeObject={handleToggleMoveWholeObject}
        onCycleTransformSpace={handleCycleTransformSpace}
        onToggleMultiSelect={() => setMultiSelect((v) => !v)}
        onToggleSnapEnabled={handleToggleSnapEnabled}
        onToggleSnapMenu={handleToggleSnapMenu}
        onCloseSnapMenu={() => setSnapMenuOpen(false)}
        onToggleSnapType={handleToggleSnapType}
        onSetAllSnapTypes={handleSetAllSnapTypes}
        onUpdateSnapStep={handleUpdateSnapStep}
      />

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

      {viewsOpen && (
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

      {showSettings && (
        <SettingsPanel
          transformSpace={transformSpace}
          gizmoMode={gizmoMode}
          gizmoSizeScale={gizmoSizeScale}
          cameraSensitivity={cameraSensitivity}
          avoidOutliner={outlinerOpen}
          onTransformSpaceChange={setTransformSpace}
          onGizmoSizeScaleChange={setGizmoSizeScale}
          onCameraSensitivityChange={setCameraSensitivity}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showDebug && <DebugOverlay stats={stats} />}

      {/* Active view plain-text informational indicator */}
      <div
        data-testid="active-view-badge"
        aria-label={`Активный вид: ${formatActiveViewLabel(activeView, projectionMode)}`}
        className={`pointer-events-none fixed left-[58px] top-[69px] z-10 select-none text-xs font-medium tracking-wide text-[#d4dae5]/80 sm:left-[70px] sm:top-[80px] xl:bottom-4 xl:left-auto xl:right-4 xl:top-auto ${
          primitivesOpen ? 'hidden xl:block' : 'block'
        }`}
      >
        {formatActiveViewLabel(activeView, projectionMode)}
      </div>
    </main>
  );
}
