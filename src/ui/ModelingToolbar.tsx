import {
  ArrowUpFromLine,
  GitCommitHorizontal,
  PackageCheck,
  Scissors,
  Slash,
  SquareDashedBottom,
  Trash2,
  X,
} from 'lucide-react';
import type { ModelingOperationType } from '../core/mesh/modelingTools';
import type { SelectionMode } from '../core/selection/selection';
import { EditableNumber } from './EditableNumber';

export interface ActiveModelingOpUi {
  type: 'extrude' | 'inset' | 'bevel' | 'loopCut';
  label: string;
  paramLabel: string;
  param: number;
  min: number;
  max: number;
  step: number;
}

interface ModelingToolbarProps {
  selectionMode: SelectionMode;
  selectedCount: number;
  hasTargetObject: boolean;
  activeOperation: ActiveModelingOpUi | null;
  feedbackMessage: string | null;
  previewInEditMode?: boolean;
  onRunOperation: (op: ModelingOperationType) => void;
  onAdjustOperation: (param: number) => void;
  onDismissOperation: () => void;
  onDismissFeedback: () => void;
}

interface ToolButtonDef {
  op: ModelingOperationType;
  label: string;
  isSupported: (mode: SelectionMode, count: number) => boolean;
  hint: string;
  danger?: boolean;
}

const TOOL_BUTTONS: readonly ToolButtonDef[] = [
  {
    op: 'extrude',
    label: 'Экструзия',
    isSupported: (mode, count) => count > 0 && (mode === 'face' || mode === 'edge'),
    hint: 'Выдавить грани или граничные рёбра',
  },
  {
    op: 'inset',
    label: 'Инсет',
    isSupported: (mode, count) => count > 0 && mode === 'face',
    hint: 'Создать внутреннюю грань с рамкой',
  },
  {
    op: 'bevel',
    label: 'Фаска',
    isSupported: (mode, count) => count > 0 && mode !== 'object',
    hint: 'Снять фаску с рёбер, граней или вершин',
  },
  {
    op: 'loopCut',
    label: 'Петля',
    isSupported: (mode, count) => count > 0 && mode === 'edge',
    hint: 'Разрезать петлю квадов поперёк выбранного ребра',
  },
  {
    op: 'merge',
    label: 'Слить',
    isSupported: (mode, count) =>
      (mode === 'vertex' && count >= 2) ||
      ((mode === 'edge' || mode === 'face') && count >= 1),
    hint: 'Объединить вершины (мин. 2) или схлопнуть рёбра/грани',
  },
  {
    op: 'close',
    label: 'Закрыть',
    isSupported: () => true,
    hint: 'Закрыть дыры меша или соединить плоские поверхности',
  },
  {
    op: 'delete',
    label: 'Удалить',
    isSupported: (mode, count) => count > 0 && mode !== 'object',
    hint: 'Удалить выбранные элементы меша',
    danger: true,
  },
];

function OperationIcon({ op }: { op: ModelingOperationType }) {
  switch (op) {
    case 'extrude':
      return <ArrowUpFromLine className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'inset':
      return <SquareDashedBottom className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'bevel':
      return <Slash className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'loopCut':
      return <Scissors className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'merge':
      return <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'close':
      return <PackageCheck className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
    case 'delete':
      return <Trash2 className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />;
  }
}

export function ModelingToolbar({
  selectionMode,
  selectedCount,
  hasTargetObject,
  activeOperation,
  feedbackMessage,
  previewInEditMode = false,
  onRunOperation,
  onAdjustOperation,
  onDismissOperation,
  onDismissFeedback,
}: ModelingToolbarProps) {
  if (!hasTargetObject && !feedbackMessage && !previewInEditMode) {
    return null;
  }
  const showTools = (hasTargetObject && selectionMode !== 'object') || previewInEditMode;
  if (!showTools && !feedbackMessage) {
    return null;
  }

  return (
    <div
      aria-label="Инструменты полигонального моделирования"
      data-testid="modeling-toolbar"
      className="flex max-w-[calc(100vw-16px)] flex-col items-center gap-1.5"
    >
      {/* Validation / usage notice banner */}
      {feedbackMessage && (
        <div
          role="status"
          className="pointer-events-auto flex max-w-[92vw] items-center gap-2 rounded-lg border border-amber-400/30 bg-[#231e19]/95 px-3 py-1.5 text-xs text-amber-200 shadow-lg"
        >
          <span>{feedbackMessage}</span>
          <button
            type="button"
            onClick={onDismissFeedback}
            aria-label="Скрыть уведомление"
            className="rounded p-0.5 text-amber-300/70 hover:bg-white/10 hover:text-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Live parameter adjuster for last operation */}
      {showTools && activeOperation && (
        <div
          data-testid="modeling-param-bar"
          className="pointer-events-auto flex w-full max-w-[360px] items-center gap-2 rounded-xl border border-[#e07b39]/40 bg-[#1b1d22]/95 px-3 py-1.5 shadow-lg"
        >
          <span className="shrink-0 text-[11px] font-semibold text-[#f5a96b]">
            {activeOperation.label}
          </span>
          <span className="shrink-0 text-[11px] text-[#9aa2b1]">
            {activeOperation.paramLabel}
          </span>
          <input
            type="range"
            aria-label={`${activeOperation.label}: ${activeOperation.paramLabel}`}
            min={activeOperation.min}
            max={activeOperation.max}
            step={activeOperation.step}
            value={Math.max(activeOperation.min, Math.min(activeOperation.max, activeOperation.param))}
            onChange={(e) => onAdjustOperation(parseFloat(e.target.value))}
            className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[#e07b39]"
          />
          <EditableNumber
            value={activeOperation.param}
            min={activeOperation.type === 'extrude' ? -50 : activeOperation.min}
            max={activeOperation.type === 'extrude' ? 50 : activeOperation.max}
            minAbs={0.001}
            decimals={3}
            ariaLabel={`Ввод: ${activeOperation.label} (${activeOperation.paramLabel})`}
            testId="modeling-param-value"
            className="w-14 shrink-0 text-[11px] font-medium text-white"
            inputClassName="w-16"
            onCommit={onAdjustOperation}
          />
          <button
            type="button"
            onClick={onDismissOperation}
            aria-label="Закрыть настройку параметров"
            className="rounded p-1 text-[#8e97a8] hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Polygonal Modeling Operations */}
      {showTools && (
        <div
          role="group"
          aria-label="Операции с геометрией"
          className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-xl border border-white/10 bg-[#1b1d22]/95 p-1 shadow-lg sm:flex-nowrap sm:gap-1"
        >
          {TOOL_BUTTONS.map((btn) => {
            const enabled = btn.isSupported(selectionMode, selectedCount);
            const isActive = activeOperation?.type === btn.op;
            return (
              <button
                key={btn.op}
                type="button"
                onClick={() => onRunOperation(btn.op)}
                disabled={!enabled}
                title={btn.hint}
                aria-label={btn.label}
                className={`flex h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] sm:h-9 sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                  !enabled
                    ? 'cursor-not-allowed text-[#5a6272]'
                    : btn.danger
                      ? 'text-[#f08b8b] hover:bg-[#4a2323]/60 hover:text-[#ffd6d6]'
                      : isActive
                        ? 'bg-[#e07b39] text-[#121316]'
                        : 'text-[#d3d9e3] hover:bg-white/10 hover:text-white'
                }`}
              >
                <OperationIcon op={btn.op} />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
