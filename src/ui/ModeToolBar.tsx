import {
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Compass,
  Globe,
  Layers2,
  Magnet,
  Minus,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { SelectionMode } from '../core/selection/selection';
import {
  resolveTransformSpace,
  type GizmoMode,
  type TransformSpace,
} from '../core/tools/gizmoMath';
import {
  SNAP_TYPE_LABELS,
  type SnapSettings,
  type SnapType,
} from '../core/tools/snapping';
import { EditableNumber } from './EditableNumber';

interface ModeToolBarProps {
  selectionMode: SelectionMode;
  gizmoMode: GizmoMode;
  moveWholeObject: boolean;
  transformSpace: TransformSpace;
  multiSelect: boolean;
  snapSettings: SnapSettings;
  snapMenuOpen: boolean;
  showModelingBar: boolean;
  onSelectionModeChange: (mode: SelectionMode) => void;
  onGizmoModeChange: (mode: GizmoMode) => void;
  onToggleMoveWholeObject: () => void;
  onCycleTransformSpace: () => void;
  onToggleMultiSelect: () => void;
  onToggleSnapEnabled: () => void;
  onToggleSnapMenu: () => void;
  onCloseSnapMenu: () => void;
  onToggleSnapType: (type: SnapType) => void;
  onSetAllSnapTypes: (enabled: boolean) => void;
  onUpdateSnapStep: (field: 'gridStep' | 'angleStepDeg' | 'scaleStep', value: number) => void;
}

const SELECTION_OPTIONS: ReadonlyArray<{
  mode: SelectionMode;
  label: string;
}> = [
  { mode: 'object', label: 'Объект' },
  { mode: 'vertex', label: 'Вершины' },
  { mode: 'edge', label: 'Рёбра' },
  { mode: 'face', label: 'Грани' },
];

const GIZMO_OPTIONS: ReadonlyArray<{
  mode: GizmoMode;
  label: string;
  title: string;
}> = [
  { mode: 'translate', label: 'Перемещение', title: 'Перемещение (по осям X / Y / Z)' },
  { mode: 'rotate', label: 'Поворот', title: 'Поворот вокруг осей X / Y / Z' },
  { mode: 'scale', label: 'Масштаб', title: 'Масштаб (изменение размера)' },
];

function SelectionIcon({ mode }: { mode: SelectionMode }) {
  switch (mode) {
    case 'object':
      return <Box className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'vertex':
      return <CircleDot className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'edge':
      return <Minus className="h-3.5 w-3.5 shrink-0 -rotate-45 sm:h-4 sm:w-4" />;
    case 'face':
      return <Square className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
  }
}

/**
 * Custom CAD-grade transform icons optimized for clarity as icon-only buttons.
 */
function GizmoIcon({ mode }: { mode: GizmoMode }) {
  switch (mode) {
    case 'translate':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="5" y1="12" x2="19" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <polygon points="12,1.8 8.8,6.2 15.2,6.2" fill="currentColor" />
          <polygon points="12,22.2 8.8,17.8 15.2,17.8" fill="currentColor" />
          <polygon points="1.8,12 6.2,8.8 6.2,15.2" fill="currentColor" />
          <polygon points="22.2,12 17.8,8.8 17.8,15.2" fill="currentColor" />
        </svg>
      );
    case 'rotate':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M19.2 12a7.2 7.2 0 1 1-2.25-5.24"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <polygon points="19.6,3.4 20.4,9.2 14.7,7.7" fill="currentColor" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        </svg>
      );
    case 'scale':
      return (
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="3.5"
            y="3.5"
            width="17"
            height="17"
            rx="2.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="3 2.4"
            opacity="0.7"
          />
          <rect
            x="4.5"
            y="12.5"
            width="7"
            height="7"
            rx="1.2"
            fill="currentColor"
          />
          <line
            x1="12.2"
            y1="11.8"
            x2="17.2"
            y2="6.8"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <polygon points="19.6,4.4 13.8,5.1 18.9,10.2" fill="currentColor" />
        </svg>
      );
  }
}

function RigidMoveObjectIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9.5 4.2 15 7.2v6.1L9.5 16.3 4 13.3V7.2L9.5 4.2Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M4 7.2 9.5 10.2 15 7.2M9.5 10.2v6.1" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <line x1="15.8" y1="17.5" x2="20.4" y2="17.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <polygon points="22.4,17.5 18.6,14.7 18.6,20.3" fill="currentColor" />
    </svg>
  );
}

function SnapCadIcon({ type, active }: { type: SnapType; active: boolean }) {
  const color = active ? '#facc15' : '#7f8899';
  switch (type) {
    case 'vertex':
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="3" y="3" width="10" height="10" fill="none" stroke={color} strokeWidth="1.8" />
        </svg>
      );
    case 'midpoint':
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
          <polygon points="8,2.5 14,13 2,13" fill="none" stroke={color} strokeWidth="1.8" />
        </svg>
      );
    case 'center':
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="5" fill="none" stroke={color} strokeWidth="1.8" />
          <line x1="5" y1="8" x2="11" y2="8" stroke={color} strokeWidth="1.3" />
          <line x1="8" y1="5" x2="8" y2="11" stroke={color} strokeWidth="1.3" />
        </svg>
      );
    case 'edge':
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
          <polygon
            points="3,3 13,3 3,13 13,13"
            fill="none"
            stroke={color}
            strokeWidth="1.6"
          />
        </svg>
      );
    case 'face':
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" fill="none" stroke={color} strokeWidth="1.6" />
          <circle cx="8" cy="8" r="2" fill={color} />
        </svg>
      );
    case 'grid':
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
          <line x1="2" y1="8" x2="14" y2="8" stroke={color} strokeWidth="1.8" />
          <line x1="8" y1="2" x2="8" y2="14" stroke={color} strokeWidth="1.8" />
        </svg>
      );
  }
}

export function ModeToolBar({
  selectionMode,
  gizmoMode,
  moveWholeObject,
  transformSpace,
  multiSelect,
  snapSettings,
  snapMenuOpen,
  showModelingBar,
  onSelectionModeChange,
  onGizmoModeChange,
  onToggleMoveWholeObject,
  onCycleTransformSpace,
  onToggleMultiSelect,
  onToggleSnapEnabled,
  onToggleSnapMenu,
  onCloseSnapMenu,
  onToggleSnapType,
  onSetAllSnapTypes,
  onUpdateSnapStep,
}: ModeToolBarProps) {
  const effectiveSpace = resolveTransformSpace(transformSpace, gizmoMode);
  const spaceLabel =
    transformSpace === 'auto'
      ? 'Авто'
      : transformSpace === 'local'
        ? 'Лок.'
        : 'Мир';
  const spaceTooltip = `Система координат: ${
    transformSpace === 'auto'
      ? `Авто (сейчас ${effectiveSpace === 'local' ? 'Лок.' : 'Мир'})`
      : transformSpace === 'local'
        ? 'Локальные оси'
        : 'Мировые оси'
  }`;

  const activeSnapTypeCount = Object.values(snapSettings.types).filter(Boolean).length;
  const snapPopoverBottomClass = showModelingBar
    ? 'bottom-[250px] max-h-[calc(100vh-310px)] md:bottom-[150px] md:max-h-[calc(100vh-200px)]'
    : 'bottom-[170px] max-h-[calc(100vh-230px)] md:bottom-[100px] md:max-h-[calc(100vh-150px)]';

  return (
    <>
      {/* AutoCAD / ArchiCAD-style Snap Configuration Popover */}
      {snapMenuOpen && (
        <section
          aria-label="Настройка привязок"
          data-testid="snap-menu-popover"
          className={`fixed left-1/2 z-30 w-[min(320px,calc(100vw-20px))] -translate-x-1/2 overflow-y-auto rounded-xl border border-white/12 bg-[#1b1d22]/98 p-3 shadow-2xl ${snapPopoverBottomClass}`}
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <div className="flex items-center gap-2">
              <Magnet
                className={`h-4 w-4 ${snapSettings.enabled ? 'text-[#facc15]' : 'text-[#8d96a6]'}`}
              />
              <h2 className="text-xs font-semibold text-[#edf0f5] sm:text-sm">
                Привязки (OSNAP)
              </h2>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleSnapEnabled}
                aria-pressed={snapSettings.enabled}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                  snapSettings.enabled
                    ? 'bg-[#e07b39] text-[#121316]'
                    : 'bg-white/8 text-[#b7beca] hover:bg-white/14'
                }`}
              >
                {snapSettings.enabled ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={onCloseSnapMenu}
                aria-label="Закрыть панель привязок"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-[#8d96a6]">
            <span>Виды привязок ({activeSnapTypeCount}/6)</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSetAllSnapTypes(true)}
                className="text-[#f0a56f] hover:underline"
              >
                Все
              </button>
              <button
                type="button"
                onClick={() => onSetAllSnapTypes(false)}
                className="text-[#9aa3b2] hover:underline"
              >
                Снять
              </button>
            </div>
          </div>

          <div className="mt-1.5 grid grid-cols-2 gap-1">
            {SNAP_TYPE_LABELS.map((item) => {
              const checked = snapSettings.types[item.type];
              return (
                <button
                  key={item.type}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  data-testid={`snap-type-${item.type}`}
                  title={item.cadHint}
                  onClick={() => onToggleSnapType(item.type)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors ${
                    checked
                      ? 'border-[#facc15]/45 bg-[#facc15]/10 text-[#f7f8fa]'
                      : 'border-white/8 bg-white/[0.02] text-[#949dad] hover:bg-white/[0.06]'
                  }`}
                >
                  <SnapCadIcon type={item.type} active={checked} />
                  <span className="min-w-0 flex-1 truncate font-medium">{item.shortLabel}</span>
                  {checked && <Check className="h-3 w-3 shrink-0 text-[#facc15]" />}
                </button>
              );
            })}
          </div>

          {/* Numeric Steps */}
          <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-white/10 pt-2.5 text-[11px]">
            <div className="flex flex-col items-center rounded-lg bg-white/[0.03] px-1.5 py-1">
              <span className="text-[10px] text-[#8d96a6]">Сетка</span>
              <EditableNumber
                value={snapSettings.gridStep}
                min={0.001}
                max={50}
                minAbs={0.001}
                decimals={3}
                ariaLabel="Шаг сетки"
                testId="snap-grid-step"
                className="w-full text-center text-[11px] font-semibold text-white"
                inputClassName="w-16 text-center"
                onCommit={(v) => onUpdateSnapStep('gridStep', v)}
              />
            </div>
            <div className="flex flex-col items-center rounded-lg bg-white/[0.03] px-1.5 py-1">
              <span className="text-[10px] text-[#8d96a6]">Угол</span>
              <EditableNumber
                value={snapSettings.angleStepDeg}
                min={0.1}
                max={180}
                minAbs={0.1}
                decimals={1}
                suffix="°"
                ariaLabel="Шаг угла"
                testId="snap-angle-step"
                className="w-full text-center text-[11px] font-semibold text-white"
                inputClassName="w-16 text-center"
                onCommit={(v) => onUpdateSnapStep('angleStepDeg', v)}
              />
            </div>
            <div className="flex flex-col items-center rounded-lg bg-white/[0.03] px-1.5 py-1">
              <span className="text-[10px] text-[#8d96a6]">Масштаб</span>
              <EditableNumber
                value={snapSettings.scaleStep}
                min={0.001}
                max={10}
                minAbs={0.001}
                decimals={3}
                ariaLabel="Шаг масштаба"
                testId="snap-scale-step"
                className="w-full text-center text-[11px] font-semibold text-white"
                inputClassName="w-16 text-center"
                onCommit={(v) => onUpdateSnapStep('scaleStep', v)}
              />
            </div>
          </div>

          <p className="mt-2 text-[10px] leading-snug text-[#7f8899]">
            Нажмите кнопку привязки для быстрого включения или отключения во время работы.
          </p>
        </section>
      )}

      <nav
        aria-label="Режимы выбора и трансформации"
        className="pointer-events-none fixed inset-x-0 bottom-[max(3.75rem,env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-1.5 px-2 md:bottom-[max(2rem,env(safe-area-inset-bottom))] md:flex-row md:justify-center md:gap-2"
      >
        {/* Selection Mode Segmented Bar */}
        <div
          role="group"
          aria-label="Режим выбора"
          className="pointer-events-auto flex max-w-full items-center gap-0.5 rounded-xl border border-white/10 bg-[#1b1d22]/95 p-1 shadow-lg sm:gap-1"
        >
          {SELECTION_OPTIONS.map((opt) => {
            const active = selectionMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => onSelectionModeChange(opt.mode)}
                aria-pressed={active}
                className={`flex h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                  active
                    ? 'bg-[#e07b39] text-[#121316]'
                    : 'text-[#b7beca] hover:bg-white/8 hover:text-white'
                }`}
              >
                <SelectionIcon mode={opt.mode} />
                <span>{opt.label}</span>
              </button>
            );
          })}

          {selectionMode !== 'object' && (
            <>
              <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden="true" />
              <button
                type="button"
                onClick={onToggleMultiSelect}
                aria-pressed={multiSelect}
                aria-label="Множественный выбор"
                title="Множественный выбор элементов касанием"
                className={`flex h-9 w-9 items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:w-auto sm:px-2.5 sm:text-xs ${
                  multiSelect
                    ? 'bg-white/16 text-[#f5a96b]'
                    : 'text-[#9aa2b1] hover:bg-white/8 hover:text-white'
                }`}
              >
                <Layers2 className="h-4 w-4 shrink-0" />
                <span className="hidden xl:inline">Мульти</span>
              </button>
            </>
          )}
        </div>

        {/* Gizmo Transform & Snapping Mode Bar (compact icon-only transform buttons) */}
        <div
          role="group"
          aria-label="Инструмент гизмо"
          className="pointer-events-auto flex max-w-full items-center gap-0.5 rounded-xl border border-white/10 bg-[#1b1d22]/95 p-1 shadow-lg sm:gap-1"
        >
          {GIZMO_OPTIONS.map((opt) => {
            const active = !moveWholeObject && gizmoMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => onGizmoModeChange(opt.mode)}
                aria-label={opt.label}
                title={opt.title}
                aria-pressed={active}
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:w-10 ${
                  active
                    ? 'bg-white/16 text-white ring-1 ring-[#e07b39]/70'
                    : 'text-[#c3cad6] hover:bg-white/8 hover:text-white'
                }`}
              >
                <GizmoIcon mode={opt.mode} />
              </button>
            );
          })}

          <button
            type="button"
            onClick={onToggleMoveWholeObject}
            aria-pressed={moveWholeObject}
            aria-label="Переместить объект целиком без деформации"
            data-testid="move-whole-object-btn"
            title="Переместить объект или группу целиком без деформации"
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 sm:text-xs ${
              moveWholeObject
                ? 'bg-[#e07b39] text-[#121316]'
                : 'text-[#c3cad6] hover:bg-white/8 hover:text-white'
            }`}
          >
            <RigidMoveObjectIcon />
            <span className="hidden xl:inline">Целиком</span>
          </button>

          <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden="true" />

          <button
            type="button"
            onClick={onCycleTransformSpace}
            aria-label={`Оси координат: ${spaceLabel}`}
            title={spaceTooltip}
            className="flex h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#f0a56f] transition-colors whitespace-nowrap shrink-0 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 sm:text-xs"
          >
            {transformSpace === 'auto' ? (
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
            ) : transformSpace === 'local' ? (
              <Compass className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Globe className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{spaceLabel}</span>
          </button>

          <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden="true" />

          {/* Snap Toggle + OSNAP Options Trigger */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onToggleSnapEnabled}
              aria-pressed={snapSettings.enabled}
              aria-label="Привязки"
              data-testid="snap-toggle-btn"
              title={`Привязки. Активно видов: ${activeSnapTypeCount}`}
              className={`flex h-9 items-center gap-1 rounded-l-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 sm:text-xs ${
                snapSettings.enabled
                  ? 'bg-[#e07b39] text-[#121316]'
                  : 'text-[#b7beca] hover:bg-white/10 hover:text-white'
              }`}
            >
              <Magnet className="h-4 w-4 shrink-0" />
              <span className="hidden xl:inline">Привязка</span>
            </button>
            <button
              type="button"
              onClick={onToggleSnapMenu}
              aria-expanded={snapMenuOpen}
              aria-label="Виды привязок"
              data-testid="snap-menu-btn"
              title="Настроить виды привязок"
              className={`flex h-9 w-7 items-center justify-center rounded-r-lg border-l border-black/20 text-[11px] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:w-7 ${
                snapMenuOpen
                  ? 'bg-white/16 text-[#facc15]'
                  : snapSettings.enabled
                    ? 'bg-[#c96828] text-[#121316] hover:bg-[#b85d21]'
                    : 'text-[#9aa2b1] hover:bg-white/10 hover:text-white'
              }`}
            >
              {snapMenuOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}
