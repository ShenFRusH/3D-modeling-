import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Folder,
  FolderOpen,
  FolderPlus,
  Grid3x3,
  Layers,
  PackageCheck,
  Trash2,
  Ungroup,
} from 'lucide-react';
import type { EntityId } from '../core/id';
import type { PrimitiveParams } from '../core/mesh/primitives';
import {
  TEXTURE_PRESETS,
  getTextureLabelRu,
  type TexturePreset,
} from '../core/scene/material';
import type { SceneObjectSummary } from '../core/scene/sceneGraph';
import type { SelectionMode } from '../core/selection/selection';
import { MATERIAL_COLOR_SWATCHES, hexToRgb, rgbToHex } from './colorUtils';
import { EditableNumber } from './EditableNumber';

export interface SelectedTransformValues {
  position: [number, number, number];
  rotationDeg: [number, number, number];
  scale: [number, number, number];
}

export interface MaterialUpdatePatch {
  baseColor?: [number, number, number];
  roughness?: number;
  metallic?: number;
  texturePreset?: TexturePreset;
  textureScale?: number;
}

interface OutlinerPanelProps {
  isOpen: boolean;
  objects: SceneObjectSummary[];
  selectedObjectId: EntityId | null;
  selectionMode: SelectionMode;
  selectedSubCount: number;
  selectedTransform: SelectedTransformValues | null;
  onToggleOpen: () => void;
  onSelectObject: (id: EntityId) => void;
  onToggleVisibility: (id: EntityId, nextVisible: boolean) => void;
  onDeleteObject: (id: EntityId) => void;
  onRenameObject: (id: EntityId, nextName: string) => void;
  onOpenCreateGroup: () => void;
  onUngroup: (groupId: EntityId) => void;
  onClearSubSelection: () => void;
  onSetObjectTransformAxis: (
    id: EntityId,
    kind: 'position' | 'rotationDeg' | 'scale',
    axis: 'x' | 'y' | 'z',
    value: number,
  ) => void;
  onUpdateObjectParams: (id: EntityId, nextParams: PrimitiveParams) => void;
  onUpdateObjectMaterial: (id: EntityId, patch: MaterialUpdatePatch) => void;
  hasClipboard: boolean;
  onPasteClipboard: () => void;
  onOpenCopyDialog: (tab: 'copy' | 'mirror' | 'multiply') => void;
  onCloseObjectHoles: () => void;
}

const LONG_PRESS_MS = 420;
const DEPTH_PADDING_CLASSES = ['pl-1', 'pl-4', 'pl-7', 'pl-10'] as const;

function getSubElementNoun(mode: SelectionMode, count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mode === 'vertex') {
    if (mod10 === 1 && mod100 !== 11) return 'вершина';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'вершины';
    return 'вершин';
  }
  if (mode === 'edge') {
    if (mod10 === 1 && mod100 !== 11) return 'ребро';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'ребра';
    return 'рёбер';
  }
  if (mod10 === 1 && mod100 !== 11) return 'грань';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'грани';
  return 'граней';
}

function formatDim(n: number): string {
  const rounded = Number(n.toFixed(2));
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
}

export function OutlinerPanel({
  isOpen,
  objects,
  selectedObjectId,
  selectionMode,
  selectedSubCount,
  selectedTransform,
  onToggleOpen,
  onSelectObject,
  onToggleVisibility,
  onDeleteObject,
  onRenameObject,
  onOpenCreateGroup,
  onUngroup,
  onClearSubSelection,
  onSetObjectTransformAxis,
  onUpdateObjectParams,
  onUpdateObjectMaterial,
  hasClipboard,
  onPasteClipboard,
  onOpenCopyDialog,
  onCloseObjectHoles,
}: OutlinerPanelProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<EntityId>>(() => new Set());
  const [renamingId, setRenamingId] = useState<EntityId | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRenameRef = useRef(false);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredIdRef = useRef<EntityId | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearLongPressTimer();
  }, []);

  useEffect(() => {
    if (renamingId !== null && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingId]);

  const startRename = (obj: SceneObjectSummary) => {
    cancelRenameRef.current = false;
    setRenamingId(obj.id);
    setRenameDraft(obj.name);
  };

  const commitRename = () => {
    if (renamingId === null) return;
    const id = renamingId;
    const trimmed = renameDraft.trim();
    const cancelled = cancelRenameRef.current;
    cancelRenameRef.current = false;
    setRenamingId(null);
    if (!cancelled && trimmed.length > 0) {
      onRenameObject(id, trimmed);
    }
  };

  const handleRowPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    obj: SceneObjectSummary,
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    longPressFiredIdRef.current = null;
    pressStartRef.current = { x: e.clientX, y: e.clientY };
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredIdRef.current = obj.id;
      longPressTimerRef.current = null;
      onSelectObject(obj.id);
      startRename(obj);
    }, LONG_PRESS_MS);
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pressStartRef.current || longPressTimerRef.current === null) return;
    if (
      Math.hypot(
        e.clientX - pressStartRef.current.x,
        e.clientY - pressStartRef.current.y,
      ) > 10
    ) {
      clearLongPressTimer();
    }
  };

  const handleRowPointerEnd = () => {
    clearLongPressTimer();
    pressStartRef.current = null;
  };

  const toggleGroupCollapse = (groupId: EntityId) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  // Compute visible rows respecting collapsed ancestor groups
  const objectById = new Map<EntityId, SceneObjectSummary>();
  for (const o of objects) objectById.set(o.id, o);

  const visibleRows = objects.filter((obj) => {
    let pid = obj.parentId;
    while (pid !== null) {
      if (collapsedGroups.has(pid)) return false;
      pid = objectById.get(pid)?.parentId ?? null;
    }
    return true;
  });

  const selectedObj = selectedObjectId !== null ? objectById.get(selectedObjectId) ?? null : null;

  return (
    <aside
      aria-label="Список объектов сцены"
      data-testid="outliner-panel"
      className={`flex max-h-[calc(100vh-140px)] flex-col rounded-xl border border-white/10 bg-[#1b1d22]/95 shadow-lg ${
        isOpen ? 'w-[258px] sm:w-[296px]' : 'w-auto'
      }`}
    >
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className="flex h-11 w-full shrink-0 items-center justify-between gap-2 rounded-xl px-3 text-xs font-semibold text-[#e8eaee] transition-colors hover:bg-white/6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-12 sm:px-4 sm:text-sm"
      >
        <span className="flex items-center gap-1.5 whitespace-nowrap sm:gap-2">
          <Layers className="h-4 w-4 text-[#e07b39]" />
          <span>Объекты</span>
          <span className="font-mono-tabular text-xs font-normal text-[#8d96a6]">
            · {objects.length}
          </span>
        </span>
        {isOpen ? (
          <ChevronUp className="h-4 w-4 text-[#8d96a6]" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[#8d96a6]" />
        )}
      </button>

      {isOpen && (
        <div className="panel-scroll flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-white/8">
          {/* Create Group Bar */}
          <div className="flex shrink-0 items-center justify-between gap-2 px-2.5 py-2">
            <button
              type="button"
              onClick={onOpenCreateGroup}
              disabled={objects.length === 0}
              data-testid="create-group-btn"
              className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-xs font-semibold text-[#dde2ec] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39]"
            >
              <FolderPlus className="h-3.5 w-3.5 text-[#e07b39]" />
              <span>Создать группу</span>
            </button>
          </div>

          {/* Scene Tree List */}
          <div className="shrink-0 border-t border-white/8 p-1.5 lg:max-h-[210px] lg:overflow-y-auto">
            {objects.length === 0 ? (
              <div className="px-3 py-5 text-center">
                <p className="text-sm font-medium text-[#b5bcc9]">Сцена пуста</p>
                <p className="mt-1 text-xs text-[#7f8899]">
                  Добавьте фигуру из панели «Примитивы»
                </p>
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {visibleRows.map((obj) => {
                  const isSelected = obj.id === selectedObjectId;
                  const isRenaming = renamingId === obj.id;
                  const isCollapsed = collapsedGroups.has(obj.id);
                  const depthClass =
                    DEPTH_PADDING_CLASSES[Math.min(obj.depth, DEPTH_PADDING_CLASSES.length - 1)];
                  const colorHex = rgbToHex(obj.baseColor);
                  const dimsText = `${formatDim(obj.dimensions.width)}×${formatDim(obj.dimensions.height)}×${formatDim(obj.dimensions.depth)}`;
                  const texLabel =
                    obj.texturePreset !== 'none'
                      ? ` · ${getTextureLabelRu(obj.texturePreset)}`
                      : '';

                  return (
                    <li
                      key={obj.id}
                      data-testid={`outliner-item-${obj.id}`}
                      className={`flex items-center gap-0.5 rounded-lg border transition-colors ${depthClass} ${
                        isSelected
                          ? 'border-[#e07b39]/60 bg-[#e07b39]/12'
                          : 'border-transparent bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      {obj.isGroup && (
                        <button
                          type="button"
                          onClick={() => toggleGroupCollapse(obj.id)}
                          aria-label={isCollapsed ? 'Развернуть группу' : 'Свернуть группу'}
                          className="flex h-8 w-6 shrink-0 items-center justify-center rounded text-[#9aa3b2] hover:bg-white/10 hover:text-white"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}

                      {isRenaming ? (
                        <div className="flex min-h-[44px] min-w-0 flex-1 items-center px-2 py-1">
                          <input
                            ref={renameInputRef}
                            type="text"
                            data-testid="rename-object-input"
                            aria-label="Новое имя объекта"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitRename();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelRenameRef.current = true;
                                setRenamingId(null);
                              }
                            }}
                            className="h-8 w-full rounded border border-[#e07b39] bg-[#121418] px-2 text-xs font-medium text-white outline-none"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-testid={`outliner-select-${obj.id}`}
                          onPointerDown={(e) => handleRowPointerDown(e, obj)}
                          onPointerMove={handleRowPointerMove}
                          onPointerUp={handleRowPointerEnd}
                          onPointerCancel={handleRowPointerEnd}
                          onContextMenu={(e) => e.preventDefault()}
                          onClick={() => {
                            if (longPressFiredIdRef.current === obj.id) {
                              longPressFiredIdRef.current = null;
                              return;
                            }
                            onSelectObject(obj.id);
                          }}
                          aria-pressed={isSelected}
                          title="Нажмите — выбрать; зажмите имя — переименовать"
                          className="flex min-h-[44px] min-w-0 flex-1 select-none items-center gap-2 px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e07b39]"
                        >
                          {obj.isGroup ? (
                            isCollapsed ? (
                              <Folder className="h-4 w-4 shrink-0 text-[#e07b39]" />
                            ) : (
                              <FolderOpen className="h-4 w-4 shrink-0 text-[#e07b39]" />
                            )
                          ) : (
                            <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 14 14" aria-hidden="true">
                              <circle
                                cx="7"
                                cy="7"
                                r="5.5"
                                fill={colorHex}
                                stroke="rgba(255,255,255,0.28)"
                                strokeWidth="1"
                              />
                            </svg>
                          )}

                          <span className="min-w-0 flex-1">
                            <span
                              className={`block truncate text-xs font-semibold sm:text-[13px] ${
                                obj.effectivelyVisible
                                  ? 'text-[#edf0f5]'
                                  : 'text-[#7c8596] line-through'
                              }`}
                            >
                              {obj.name}
                            </span>
                            <span className="font-mono-tabular block truncate text-[10px] text-[#8f98a8]">
                              {obj.isGroup
                                ? `Группа · ${obj.childCount} эл. · ${dimsText}`
                                : `${dimsText}${texLabel} · ${obj.faceCount} гр.`}
                            </span>
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onToggleVisibility(obj.id, !obj.visible)}
                        aria-label={
                          obj.visible ? `Скрыть ${obj.name}` : `Показать ${obj.name}`
                        }
                        title={obj.visible ? 'Скрыть' : 'Показать'}
                        className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-[#9aa3b2] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39]"
                      >
                        {obj.visible ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteObject(obj.id)}
                        aria-label={`Удалить ${obj.name}`}
                        title={`Удалить ${obj.name}`}
                        className="mr-0.5 flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-[#a88989] transition-colors hover:bg-[#e5484d]/20 hover:text-[#ff787c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5484d]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Selected Object / Group Inspector */}
          {selectedObj && (
            <div
              data-testid="object-inspector"
              className="shrink-0 border-t border-white/10 px-2.5 py-2.5 text-[11px] text-[#9aa3b2] lg:max-h-[270px] lg:overflow-y-auto"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-[#e8eaee]">
                  Параметры: {selectedObj.name}
                </span>
                {selectedObj.parentId !== null && selectedObj.parentName && (
                  <button
                    type="button"
                    onClick={() => onSelectObject(selectedObj.parentId!)}
                    className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-medium text-[#f0a56f] hover:bg-white/14"
                  >
                    ↑ {selectedObj.parentName}
                  </button>
                )}
              </div>

              {/* Sub-selection quick status */}
              {selectionMode !== 'object' && (
                <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-2 py-1.5">
                  <span className="font-mono-tabular text-[#d7dce5]">
                    {selectedSubCount > 0
                      ? `Выбрано: ${selectedSubCount} ${getSubElementNoun(selectionMode, selectedSubCount)}`
                      : `Нажмите на ${selectionMode === 'vertex' ? 'вершину' : selectionMode === 'edge' ? 'ребро' : 'грань'}`}
                  </span>
                  {selectedSubCount > 0 && (
                    <button
                      type="button"
                      onClick={onClearSubSelection}
                      className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#e07b39] transition-colors hover:bg-white/8"
                    >
                      Снять
                    </button>
                  )}
                </div>
              )}

              {/* Geometry / Dimensions */}
              {!selectedObj.isGroup && (
                <div className="mb-2.5 space-y-1.5 rounded-lg border border-white/8 bg-white/[0.02] p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#8d96a6]">
                      Размеры
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[#cfd5e0]">
                      {formatDim(selectedObj.dimensions.width)} ×{' '}
                      {formatDim(selectedObj.dimensions.height)} ×{' '}
                      {formatDim(selectedObj.dimensions.depth)}
                    </span>
                  </div>

                  {selectedObj.geometryModified ? (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[10px] text-[#9aa3b2]">
                        Геометрия изменена вручную
                      </span>
                      {selectedObj.primitiveParams && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateObjectParams(selectedObj.id, selectedObj.primitiveParams!)
                          }
                          className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-medium text-[#f0a56f] hover:bg-white/14"
                        >
                          Сбросить
                        </button>
                      )}
                    </div>
                  ) : (
                    selectedObj.primitiveParams && (
                      <div className="grid grid-cols-3 gap-1 pt-0.5">
                        {selectedObj.primitiveParams.type === 'cube' && (
                          <>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Шир.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.width}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Ширина куба"
                                testId="inspector-param-width"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'cube',
                                    width: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Выс.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.height}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Высота куба"
                                testId="inspector-param-height"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'cube',
                                    height: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Глуб.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.depth}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Глубина куба"
                                testId="inspector-param-depth"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'cube',
                                    depth: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                          </>
                        )}

                        {selectedObj.primitiveParams.type === 'plane' && (
                          <>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Шир.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.width}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Ширина плоскости"
                                testId="inspector-param-width"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'plane',
                                    width: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Глуб.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.depth}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Глубина плоскости"
                                testId="inspector-param-depth"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'plane',
                                    depth: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                          </>
                        )}

                        {selectedObj.primitiveParams.type === 'sphere' && (
                          <>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Рад.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.radius}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Радиус сферы"
                                testId="inspector-param-radius"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'sphere',
                                    radius: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Сегм.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.segments}
                                min={6}
                                max={64}
                                decimals={0}
                                ariaLabel="Сегменты сферы"
                                testId="inspector-param-segments"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'sphere',
                                    segments: Math.round(v),
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Кольца</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.rings}
                                min={4}
                                max={48}
                                decimals={0}
                                ariaLabel="Кольца сферы"
                                testId="inspector-param-rings"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'sphere',
                                    rings: Math.round(v),
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                          </>
                        )}

                        {selectedObj.primitiveParams.type === 'cylinder' && (
                          <>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Рад.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.radius}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Радиус цилиндра"
                                testId="inspector-param-radius"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'cylinder',
                                    radius: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Выс.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.height}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Высота цилиндра"
                                testId="inspector-param-height"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'cylinder',
                                    height: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Сегм.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.segments}
                                min={3}
                                max={64}
                                decimals={0}
                                ariaLabel="Сегменты цилиндра"
                                testId="inspector-param-segments"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'cylinder',
                                    segments: Math.round(v),
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                          </>
                        )}

                        {selectedObj.primitiveParams.type === 'torus' && (
                          <>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Рад.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.majorRadius}
                                min={0.001}
                                max={100}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Большой радиус тора"
                                testId="inspector-param-major-radius"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'torus',
                                    majorRadius: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Толщ.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.minorRadius}
                                min={0.001}
                                max={50}
                                minAbs={0.001}
                                decimals={2}
                                ariaLabel="Малый радиус тора"
                                testId="inspector-param-minor-radius"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'torus',
                                    minorRadius: v,
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                            <div className="flex flex-col items-center rounded bg-white/[0.04] px-1 py-0.5">
                              <span className="text-[9px] text-[#7f8899]">Сегм.</span>
                              <EditableNumber
                                value={selectedObj.primitiveParams.majorSegments}
                                min={6}
                                max={64}
                                decimals={0}
                                ariaLabel="Сегменты тора"
                                testId="inspector-param-segments"
                                className="w-full text-center text-[11px] text-white"
                                inputClassName="w-12 text-center"
                                onCommit={(v) =>
                                  onUpdateObjectParams(selectedObj.id, {
                                    ...selectedObj.primitiveParams!,
                                    type: 'torus',
                                    majorSegments: Math.round(v),
                                  } as PrimitiveParams)
                                }
                              />
                            </div>
                          </>
                        )}
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Transform: Position, Rotation, Scale */}
              {selectedTransform && (
                <div className="mb-2.5 space-y-1.5 rounded-lg border border-white/8 bg-white/[0.02] p-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="shrink-0 text-[#7f8899]">Поз.</span>
                    <div className="flex items-center gap-1">
                      <EditableNumber
                        value={selectedTransform.position[0]}
                        decimals={2}
                        ariaLabel="Позиция X"
                        testId="outliner-pos-x"
                        className="w-12 text-[11px] text-[#e68a8a]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'position', 'x', val)
                        }
                      />
                      <EditableNumber
                        value={selectedTransform.position[1]}
                        decimals={2}
                        ariaLabel="Позиция Y"
                        testId="outliner-pos-y"
                        className="w-12 text-[11px] text-[#7ed68e]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'position', 'y', val)
                        }
                      />
                      <EditableNumber
                        value={selectedTransform.position[2]}
                        decimals={2}
                        ariaLabel="Позиция Z"
                        testId="outliner-pos-z"
                        className="w-12 text-[11px] text-[#7fb2ff]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'position', 'z', val)
                        }
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    <span className="shrink-0 text-[#7f8899]">Пов.°</span>
                    <div className="flex items-center gap-1">
                      <EditableNumber
                        value={selectedTransform.rotationDeg[0]}
                        decimals={1}
                        ariaLabel="Поворот X"
                        testId="outliner-rot-x"
                        className="w-12 text-[11px] text-[#e68a8a]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'rotationDeg', 'x', val)
                        }
                      />
                      <EditableNumber
                        value={selectedTransform.rotationDeg[1]}
                        decimals={1}
                        ariaLabel="Поворот Y"
                        testId="outliner-rot-y"
                        className="w-12 text-[11px] text-[#7ed68e]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'rotationDeg', 'y', val)
                        }
                      />
                      <EditableNumber
                        value={selectedTransform.rotationDeg[2]}
                        decimals={1}
                        ariaLabel="Поворот Z"
                        testId="outliner-rot-z"
                        className="w-12 text-[11px] text-[#7fb2ff]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'rotationDeg', 'z', val)
                        }
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    <span className="shrink-0 text-[#7f8899]">Масш.</span>
                    <div className="flex items-center gap-1">
                      <EditableNumber
                        value={selectedTransform.scale[0]}
                        minAbs={0.001}
                        decimals={2}
                        ariaLabel="Масштаб X"
                        testId="outliner-scale-x"
                        className="w-12 text-[11px] text-[#e68a8a]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'scale', 'x', val)
                        }
                      />
                      <EditableNumber
                        value={selectedTransform.scale[1]}
                        minAbs={0.001}
                        decimals={2}
                        ariaLabel="Масштаб Y"
                        testId="outliner-scale-y"
                        className="w-12 text-[11px] text-[#7ed68e]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'scale', 'y', val)
                        }
                      />
                      <EditableNumber
                        value={selectedTransform.scale[2]}
                        minAbs={0.001}
                        decimals={2}
                        ariaLabel="Масштаб Z"
                        testId="outliner-scale-z"
                        className="w-12 text-[11px] text-[#7fb2ff]"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onSetObjectTransformAxis(selectedObj.id, 'scale', 'z', val)
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Material & Texture (for non-group meshes) */}
              {!selectedObj.isGroup && (
                <div className="mb-2.5 space-y-2 rounded-lg border border-white/8 bg-white/[0.02] p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#8d96a6]">
                      Цвет и текстура
                    </span>
                    <input
                      type="color"
                      aria-label="Цвет объекта"
                      data-testid="inspector-color-picker"
                      value={rgbToHex(selectedObj.baseColor)}
                      onChange={(e) =>
                        onUpdateObjectMaterial(selectedObj.id, {
                          baseColor: hexToRgb(e.target.value),
                        })
                      }
                      className="h-6 w-7 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {MATERIAL_COLOR_SWATCHES.map((sw) => {
                      const hex = rgbToHex(sw.rgb);
                      const active =
                        hex.toLowerCase() === rgbToHex(selectedObj.baseColor).toLowerCase();
                      return (
                        <button
                          key={sw.label}
                          type="button"
                          onClick={() =>
                            onUpdateObjectMaterial(selectedObj.id, { baseColor: [...sw.rgb] })
                          }
                          aria-label={sw.label}
                          title={sw.label}
                          className={`flex h-6 w-6 items-center justify-center rounded-full border transition-transform ${
                            active
                              ? 'scale-110 border-[#e07b39] ring-1 ring-[#e07b39]'
                              : 'border-white/15 hover:scale-105'
                          }`}
                        >
                          <svg className="h-4 w-4" viewBox="0 0 16 16" aria-hidden="true">
                            <circle cx="8" cy="8" r="7" fill={hex} />
                          </svg>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-[#8d96a6]">Текстура</span>
                    <select
                      aria-label="Текстура объекта"
                      data-testid="inspector-texture-select"
                      value={selectedObj.texturePreset}
                      onChange={(e) =>
                        onUpdateObjectMaterial(selectedObj.id, {
                          texturePreset: e.target.value as TexturePreset,
                        })
                      }
                      className="h-7 min-w-0 flex-1 rounded border border-white/12 bg-[#121418] px-1.5 text-[11px] font-medium text-white outline-none focus:border-[#e07b39]"
                    >
                      {TEXTURE_PRESETS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.labelRu}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedObj.texturePreset !== 'none' && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8d96a6]">Масштаб текстуры</span>
                      <EditableNumber
                        value={selectedObj.textureScale}
                        min={0.1}
                        max={20}
                        minAbs={0.1}
                        decimals={2}
                        ariaLabel="Масштаб текстуры"
                        testId="inspector-texture-scale"
                        className="w-14 text-[11px] text-white"
                        inputClassName="w-14"
                        onCommit={(val) =>
                          onUpdateObjectMaterial(selectedObj.id, { textureScale: val })
                        }
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <div className="flex items-center justify-between rounded bg-white/[0.04] px-1.5 py-0.5">
                      <span className="text-[10px] text-[#7f8899]">Шерох.</span>
                      <EditableNumber
                        value={selectedObj.roughness}
                        min={0.05}
                        max={1}
                        decimals={2}
                        ariaLabel="Шероховатость"
                        testId="inspector-roughness"
                        className="w-10 text-[11px] text-white"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onUpdateObjectMaterial(selectedObj.id, { roughness: val })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between rounded bg-white/[0.04] px-1.5 py-0.5">
                      <span className="text-[10px] text-[#7f8899]">Металл</span>
                      <EditableNumber
                        value={selectedObj.metallic}
                        min={0}
                        max={1}
                        decimals={2}
                        ariaLabel="Металличность"
                        testId="inspector-metallic"
                        className="w-10 text-[11px] text-white"
                        inputClassName="w-12"
                        onCommit={(val) =>
                          onUpdateObjectMaterial(selectedObj.id, { metallic: val })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Archicad Copy / Mirror / Multiply Actions */}
              <div className="mb-2 space-y-1.5">
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    data-testid="outliner-copy-btn"
                    onClick={() => onOpenCopyDialog('copy')}
                    title="Копировать, дублировать или сдвинуть копию"
                    className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1 text-[10.5px] font-semibold text-[#d3d9e3] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10 hover:text-white"
                  >
                    <Copy className="h-3 w-3 shrink-0 text-[#e07b39]" />
                    <span className="truncate">Копия</span>
                  </button>
                  <button
                    type="button"
                    data-testid="outliner-mirror-btn"
                    onClick={() => onOpenCopyDialog('mirror')}
                    title="Зеркальное отражение или зеркальная копия (Ctrl+M)"
                    className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1 text-[10.5px] font-semibold text-[#d3d9e3] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10 hover:text-white"
                  >
                    <FlipHorizontal2 className="h-3 w-3 shrink-0 text-[#e07b39]" />
                    <span className="truncate">Зеркало</span>
                  </button>
                  <button
                    type="button"
                    data-testid="outliner-multiply-btn"
                    onClick={() => onOpenCopyDialog('multiply')}
                    title="Тиражирование: ряд, круг, спираль, матрица (Ctrl+U)"
                    className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1 text-[10.5px] font-semibold text-[#d3d9e3] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10 hover:text-white"
                  >
                    <Grid3x3 className="h-3 w-3 shrink-0 text-[#e07b39]" />
                    <span className="truncate">Тираж</span>
                  </button>
                </div>

                {hasClipboard && (
                  <button
                    type="button"
                    data-testid="outliner-paste-btn"
                    onClick={onPasteClipboard}
                    className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-[#38bdf8]/35 bg-[#38bdf8]/10 px-2 text-[10.5px] font-medium text-[#e0f2fe] transition-colors hover:bg-[#38bdf8]/18"
                  >
                    <ClipboardPaste className="h-3 w-3 shrink-0 text-[#38bdf8]" />
                    <span>Вставить из буфера</span>
                  </button>
                )}
              </div>

              {/* Actions */}
              {selectedObj.isGroup ? (
                <button
                  type="button"
                  onClick={() => onUngroup(selectedObj.id)}
                  data-testid="ungroup-btn"
                  className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-semibold text-[#d3d9e3] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39]"
                >
                  <Ungroup className="h-3.5 w-3.5 shrink-0 text-[#e07b39]" />
                  <span>Разгруппировать</span>
                </button>
              ) : (
                selectionMode === 'object' && (
                  <button
                    type="button"
                    onClick={onCloseObjectHoles}
                    title="Закрыть дыры меша или соединить плоские поверхности"
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-semibold text-[#d3d9e3] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39]"
                  >
                    <PackageCheck className="h-3.5 w-3.5 shrink-0 text-[#e07b39]" />
                    <span>Закрыть объект</span>
                  </button>
                )
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
