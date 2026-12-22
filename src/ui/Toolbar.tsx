import { useEffect, useRef } from 'react';
import {
  Activity,
  Axis3d,
  Box,
  Grid3x3,
  Redo2,
  SlidersHorizontal,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import type { ShadingMode } from '../render/viewportRenderer';
import { EditableNumber } from './EditableNumber';

interface ToolbarProps {
  shadingMode: ShadingMode;
  showGrid: boolean;
  gridStep: number;
  gridMenuOpen: boolean;
  avoidOutliner: boolean;
  showAxes: boolean;
  showDebug: boolean;
  showSettings: boolean;
  viewsOpen: boolean;
  sectionActive: boolean;
  cameraLocked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  onShadingModeChange: (mode: ShadingMode) => void;
  onToggleGrid: () => void;
  onOpenGridMenu: () => void;
  onCloseGridMenu: () => void;
  onGridStepChange: (step: number) => void;
  onToggleAxes: () => void;
  onToggleDebug: () => void;
  onToggleSettings: () => void;
  onToggleViews: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

const GRID_STEP_PRESETS = [0.25, 0.5, 1, 2] as const;
const LONG_PRESS_MS = 420;

export function Toolbar({
  shadingMode,
  showGrid,
  gridStep,
  gridMenuOpen,
  avoidOutliner,
  showAxes,
  showDebug,
  showSettings,
  viewsOpen,
  sectionActive,
  cameraLocked,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  onShadingModeChange,
  onToggleGrid,
  onOpenGridMenu,
  onCloseGridMenu,
  onGridStepChange,
  onToggleAxes,
  onToggleDebug,
  onToggleSettings,
  onToggleViews,
  onUndo,
  onRedo,
}: ToolbarProps) {
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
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

  const handleGridPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    longPressTriggeredRef.current = false;
    pressStartRef.current = { x: e.clientX, y: e.clientY };
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      longPressTimerRef.current = null;
      onOpenGridMenu();
    }, LONG_PRESS_MS);
  };

  const handleGridPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pressStartRef.current || longPressTimerRef.current === null) return;
    const dist = Math.hypot(
      e.clientX - pressStartRef.current.x,
      e.clientY - pressStartRef.current.y,
    );
    if (dist > 10) {
      clearLongPressTimer();
    }
  };

  const handleGridPointerEnd = () => {
    clearLongPressTimer();
    pressStartRef.current = null;
  };

  const handleGridClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    onToggleGrid();
  };

  return (
    <>
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-1.5 px-2.5 pt-2.5 sm:gap-2 sm:px-4 sm:pt-3">
        {/* Zone 1: Brand + Undo/Redo */}
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#1b1d22]/95 p-1 shadow-lg sm:gap-1 sm:px-2 sm:py-1">
          <span className="hidden px-1.5 text-sm font-semibold tracking-tight text-[#edf0f5] whitespace-nowrap shrink-0 min-[480px]:inline">
            Форма3D
          </span>
          <span
            className="mx-1 hidden h-5 w-px bg-white/10 min-[480px]:inline-block"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label={undoLabel ? `Отменить: ${undoLabel}` : 'Отменить'}
            title={undoLabel ? `Отменить: ${undoLabel}` : 'Нечего отменять'}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#c7cdd8] transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent sm:h-10 sm:w-10"
          >
            <Undo2 className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label={redoLabel ? `Повторить: ${redoLabel}` : 'Повторить'}
            title={redoLabel ? `Повторить: ${redoLabel}` : 'Нечего повторять'}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#c7cdd8] transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent sm:h-10 sm:w-10"
          >
            <Redo2 className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
          </button>
        </div>

        {/* Zone 2: Shading mode switch */}
        <div
          role="group"
          aria-label="Режим отображения"
          className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#1b1d22]/95 p-1 shadow-lg sm:gap-1"
        >
          <button
            type="button"
            onClick={() => onShadingModeChange('solid')}
            aria-label="Сплошной"
            aria-pressed={shadingMode === 'solid'}
            title="Сплошной режим"
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-3 sm:text-sm ${
              shadingMode === 'solid'
                ? 'bg-[#e07b39] text-[#121316]'
                : 'text-[#b7beca] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Box className="h-4 w-4" />
            <span className="hidden sm:inline">Сплошной</span>
          </button>
          <button
            type="button"
            onClick={() => onShadingModeChange('wireframe')}
            aria-label="Каркас"
            aria-pressed={shadingMode === 'wireframe'}
            title="Каркасный режим"
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-3 sm:text-sm ${
              shadingMode === 'wireframe'
                ? 'bg-[#e07b39] text-[#121316]'
                : 'text-[#b7beca] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Grid3x3 className="h-4 w-4" />
            <span className="hidden sm:inline">Каркас</span>
          </button>
        </div>

        {/* Zone 3: Viewport helpers */}
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#1b1d22]/95 p-1 shadow-lg sm:gap-1">
          <button
            type="button"
            data-testid="grid-toggle-btn"
            onPointerDown={handleGridPointerDown}
            onPointerMove={handleGridPointerMove}
            onPointerUp={handleGridPointerEnd}
            onPointerCancel={handleGridPointerEnd}
            onContextMenu={(e) => e.preventDefault()}
            onClick={handleGridClick}
            aria-pressed={showGrid}
            aria-expanded={gridMenuOpen}
            aria-label="Переключить сетку пола (зажмите для настройки шага)"
            title="Нажмите — сетка вкл/выкл; зажмите — шаг сетки"
            className={`flex h-9 select-none items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 xl:px-3 xl:text-sm ${
              gridMenuOpen
                ? 'bg-[#e07b39]/25 text-[#f5a96b] ring-1 ring-[#e07b39]/60'
                : showGrid
                  ? 'bg-white/12 text-white'
                  : 'text-[#9aa2b1] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Grid3x3 className="h-4 w-4" />
            <span className="hidden xl:inline">Сетка</span>
          </button>

          <button
            type="button"
            onClick={onToggleAxes}
            aria-pressed={showAxes}
            aria-label="Переключить оси координат"
            title="Оси XYZ"
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 xl:px-3 xl:text-sm ${
              showAxes
                ? 'bg-white/12 text-white'
                : 'text-[#9aa2b1] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Axis3d className="h-4 w-4" />
            <span className="hidden xl:inline">Оси</span>
          </button>

          <button
            type="button"
            data-testid="views-toggle-btn"
            onClick={onToggleViews}
            aria-pressed={viewsOpen}
            aria-expanded={viewsOpen}
            aria-label="Виды и плоскость вида"
            title="Виды камеры, привязка к центру и плоскость вида"
            className={`relative flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 xl:px-3 xl:text-sm ${
              viewsOpen
                ? 'bg-[#e07b39] text-[#121316]'
                : sectionActive || cameraLocked
                  ? 'bg-[#38bdf8]/20 text-[#bae6fd] ring-1 ring-[#38bdf8]/45'
                  : 'text-[#b7beca] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Video className="h-4 w-4" />
            <span className="hidden xl:inline">Виды</span>
            {!viewsOpen && (sectionActive || cameraLocked) && (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#38bdf8]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleDebug}
            aria-pressed={showDebug}
            aria-label="Показать или скрыть отладочную статистику"
            title="Счётчик FPS и полигонов"
            className={`flex h-9 items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 xl:px-3 xl:text-sm ${
              showDebug
                ? 'bg-white/12 text-[#f0a56f]'
                : 'text-[#9aa2b1] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Activity className="h-4 w-4" />
            <span className="hidden xl:inline">Отладка</span>
          </button>

          <button
            type="button"
            onClick={onToggleSettings}
            aria-pressed={showSettings}
            aria-label="Настройки"
            title="Настройки осей и управления"
            className={`flex h-9 items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-10 sm:px-2.5 xl:px-3 xl:text-sm ${
              showSettings
                ? 'bg-[#e07b39] text-[#121316]'
                : 'text-[#9aa2b1] hover:bg-white/8 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden xl:inline">Настройки</span>
          </button>
        </div>
      </header>

      {/* Long-press Grid Step Configuration Popover */}
      {gridMenuOpen && (
        <section
          aria-label="Настройка шага сетки"
          data-testid="grid-step-popover"
          className={`fixed right-2.5 top-[58px] z-30 w-[min(280px,calc(100vw-20px))] rounded-xl border border-white/12 bg-[#1b1d22]/98 p-3.5 shadow-2xl sm:right-4 sm:top-[68px] ${
            avoidOutliner ? 'xl:right-[324px]' : ''
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <div className="flex items-center gap-2">
              <Grid3x3 className="h-4 w-4 text-[#e07b39]" />
              <h2 className="text-sm font-semibold text-[#edf0f5]">Сетка пола</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleGrid}
                aria-pressed={showGrid}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                  showGrid
                    ? 'bg-[#e07b39] text-[#121316]'
                    : 'bg-white/8 text-[#b7beca] hover:bg-white/14'
                }`}
              >
                {showGrid ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={onCloseGridMenu}
                aria-label="Закрыть настройку сетки"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#cfd5e0]">Шаг сетки (м)</span>
              <EditableNumber
                value={gridStep}
                min={0.001}
                max={50}
                minAbs={0.001}
                decimals={3}
                ariaLabel="Шаг сетки пола"
                testId="grid-step-value"
                className="rounded-md bg-white/[0.06] px-2 py-1 text-xs font-semibold text-white"
                inputClassName="w-20 text-center"
                onCommit={onGridStepChange}
              />
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {GRID_STEP_PRESETS.map((preset) => {
                const active = Math.abs(gridStep - preset) < 1e-4;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onGridStepChange(preset)}
                    className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#e07b39] bg-[#e07b39]/20 text-[#f5a96b]'
                        : 'border-white/10 bg-white/[0.04] text-[#c3cad6] hover:bg-white/10'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] leading-snug text-[#8d96a6]">
              Задаёт размер ячеек сетки во вьюпорте и шаг привязки к сетке.
            </p>
          </div>
        </section>
      )}
    </>
  );
}
