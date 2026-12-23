import { useEffect, useState } from 'react';
import {
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  CopyPlus,
  FlipHorizontal2,
  Grid3x3,
  MoveRight,
  RotateCw,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DEFAULT_MULTIPLY_OPTIONS,
  MAX_LINEAR_COPIES,
  estimateMultiplyCount,
  getAxisCoord,
  resolveMirrorPlaneCoord,
  type CopyWithOffsetOptions,
  type MirrorAxis,
  type MirrorOptions,
  type MirrorPlaneOrigin,
  type MultiplyDistributionMethod,
  type MultiplyDistributionMode,
  type MultiplyOptions,
  type RotateCenterMode,
} from '../core/tools/copyOperations';
import type { Vec3 } from '../core/math/vec3';
import { EditableNumber } from './EditableNumber';

export type CopyDialogTab = 'copy' | 'mirror' | 'multiply';

interface CopyOperationsDialogProps {
  initialTab: CopyDialogTab;
  sourceName: string;
  sourcePosition: Vec3;
  hasClipboard: boolean;
  clipboardName: string | null;
  onCancel: () => void;
  onQuickDuplicate: () => void;
  onCopyToClipboard: () => void;
  onPasteFromClipboard: () => void;
  onApplyCopyOffset: (options: CopyWithOffsetOptions) => void;
  onApplyMirror: (options: MirrorOptions) => void;
  onApplyMultiply: (options: MultiplyOptions) => void;
}

const AXIS_OPTIONS: ReadonlyArray<{
  axis: MirrorAxis;
  label: string;
  planeLabel: string;
  accent: string;
}> = [
  { axis: 'x', label: 'X', planeLabel: 'YZ (по X)', accent: 'text-[#e68a8a]' },
  { axis: 'y', label: 'Y', planeLabel: 'XZ (по Y)', accent: 'text-[#7ed68e]' },
  { axis: 'z', label: 'Z', planeLabel: 'XY (по Z)', accent: 'text-[#7fb2ff]' },
];

const MULTIPLY_MODES: ReadonlyArray<{
  mode: MultiplyDistributionMode;
  label: string;
  hint: string;
}> = [
  { mode: 'drag', label: 'Смещение', hint: 'Линейный ряд' },
  { mode: 'rotate', label: 'Вращение', hint: 'По дуге / кругу' },
  { mode: 'elevate', label: 'Спираль', hint: 'Поворот и подъём' },
  { mode: 'matrix', label: 'Матрица', hint: 'Сетка X×Y×Z' },
];

function MultiplyModeIcon({ mode }: { mode: MultiplyDistributionMode }) {
  switch (mode) {
    case 'drag':
      return <MoveRight className="h-3.5 w-3.5 shrink-0" />;
    case 'rotate':
      return <RotateCw className="h-3.5 w-3.5 shrink-0" />;
    case 'elevate':
      return <TrendingUp className="h-3.5 w-3.5 shrink-0" />;
    case 'matrix':
      return <Grid3x3 className="h-3.5 w-3.5 shrink-0" />;
  }
}

export function CopyOperationsDialog({
  initialTab,
  sourceName,
  sourcePosition,
  hasClipboard,
  clipboardName,
  onCancel,
  onQuickDuplicate,
  onCopyToClipboard,
  onPasteFromClipboard,
  onApplyCopyOffset,
  onApplyMirror,
  onApplyMultiply,
}: CopyOperationsDialogProps) {
  const [tab, setTab] = useState<CopyDialogTab>(initialTab);

  // Copy with offset state
  const [copyCount, setCopyCount] = useState(1);
  const [copyOffsetX, setCopyOffsetX] = useState(2.2);
  const [copyOffsetY, setCopyOffsetY] = useState(0);
  const [copyOffsetZ, setCopyOffsetZ] = useState(0);
  const [copyGroupResult, setCopyGroupResult] = useState(false);

  // Mirror state
  const [mirrorAxis, setMirrorAxis] = useState<MirrorAxis>('x');
  const [mirrorOrigin, setMirrorOrigin] = useState<MirrorPlaneOrigin>('origin');
  const [mirrorCustomCoord, setMirrorCustomCoord] = useState(0);
  const [mirrorCopy, setMirrorCopy] = useState(true);

  // Multiply state
  const [multiply, setMultiply] = useState<MultiplyOptions>({
    ...DEFAULT_MULTIPLY_OPTIONS,
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const effectivePlaneCoord = resolveMirrorPlaneCoord(sourcePosition, {
    axis: mirrorAxis,
    planeOrigin: mirrorOrigin,
    planeCoord: mirrorCustomCoord,
  });
  const multiplyCount = estimateMultiplyCount(multiply);

  const handleApply = () => {
    if (tab === 'copy') {
      onApplyCopyOffset({
        count: Math.max(1, Math.min(MAX_LINEAR_COPIES, Math.round(copyCount))),
        offsetX: copyOffsetX,
        offsetY: copyOffsetY,
        offsetZ: copyOffsetZ,
        groupResult: copyGroupResult,
      });
      return;
    }
    if (tab === 'mirror') {
      onApplyMirror({
        axis: mirrorAxis,
        planeOrigin: mirrorOrigin,
        planeCoord: mirrorCustomCoord,
        mirrorCopy,
      });
      return;
    }
    onApplyMultiply(multiply);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Копирование, зеркало и тиражирование"
        data-testid="copy-operations-dialog"
        className="flex max-h-[88vh] w-full max-w-[420px] flex-col rounded-2xl border border-white/12 bg-[#1b1d22] shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <CopyPlus className="h-4 w-4 shrink-0 text-[#e07b39]" />
              <h2 className="truncate text-sm font-semibold text-[#edf0f5] sm:text-base">
                Операции копирования
              </h2>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-[#8d96a6]">
              Объект: {sourceName}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Закрыть окно копирования"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid shrink-0 grid-cols-3 gap-1 border-b border-white/10 bg-[#15171c] p-1.5">
          {(
            [
              { id: 'copy', label: 'Копия', Icon: Copy },
              { id: 'mirror', label: 'Зеркало', Icon: FlipHorizontal2 },
              { id: 'multiply', label: 'Тираж', Icon: Grid3x3 },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`copy-tab-${id}`}
                aria-pressed={active}
                onClick={() => setTab(id)}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#e07b39] text-[#121316]'
                    : 'text-[#b7beca] hover:bg-white/8 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="panel-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
          {tab === 'copy' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="copy-quick-duplicate-btn"
                  onClick={onQuickDuplicate}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 text-xs font-semibold text-[#e6eaf0] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10"
                >
                  <Copy className="h-3.5 w-3.5 text-[#e07b39]" />
                  <span>Дублировать</span>
                </button>
                <button
                  type="button"
                  data-testid="copy-to-clipboard-btn"
                  onClick={onCopyToClipboard}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 text-xs font-semibold text-[#e6eaf0] transition-colors hover:border-[#e07b39]/50 hover:bg-white/10"
                >
                  <ClipboardCopy className="h-3.5 w-3.5 text-[#f5a96b]" />
                  <span>В буфер</span>
                </button>
              </div>

              {hasClipboard && (
                <button
                  type="button"
                  data-testid="copy-paste-btn"
                  onClick={onPasteFromClipboard}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-3 text-xs font-medium text-[#e0f2fe] transition-colors hover:bg-[#38bdf8]/18"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-[#38bdf8]" />
                  <span className="truncate">
                    Вставить из буфера{clipboardName ? `: «${clipboardName}»` : ''}
                  </span>
                </button>
              )}

              <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#9aa3b2]">
                  Переместить копию (точный сдвиг)
                </p>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#c7cdd8]">Количество копий</span>
                  <EditableNumber
                    value={copyCount}
                    min={1}
                    max={MAX_LINEAR_COPIES}
                    decimals={0}
                    ariaLabel="Количество копий"
                    testId="copy-offset-count"
                    className="w-16 rounded bg-white/[0.06] py-1 text-center text-xs font-semibold text-white"
                    inputClassName="w-16 text-center"
                    onCommit={(v) => setCopyCount(Math.max(1, Math.min(MAX_LINEAR_COPIES, Math.round(v))))}
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <div className="flex flex-col items-center rounded-lg bg-white/[0.04] px-1.5 py-1">
                    <span className="text-[10px] font-medium text-[#e68a8a]">ΔX (м)</span>
                    <EditableNumber
                      value={copyOffsetX}
                      decimals={2}
                      ariaLabel="Смещение X"
                      testId="copy-offset-x"
                      className="w-full text-center text-xs font-semibold text-white"
                      inputClassName="w-16 text-center"
                      onCommit={setCopyOffsetX}
                    />
                  </div>
                  <div className="flex flex-col items-center rounded-lg bg-white/[0.04] px-1.5 py-1">
                    <span className="text-[10px] font-medium text-[#7ed68e]">ΔY (м)</span>
                    <EditableNumber
                      value={copyOffsetY}
                      decimals={2}
                      ariaLabel="Смещение Y"
                      testId="copy-offset-y"
                      className="w-full text-center text-xs font-semibold text-white"
                      inputClassName="w-16 text-center"
                      onCommit={setCopyOffsetY}
                    />
                  </div>
                  <div className="flex flex-col items-center rounded-lg bg-white/[0.04] px-1.5 py-1">
                    <span className="text-[10px] font-medium text-[#7fb2ff]">ΔZ (м)</span>
                    <EditableNumber
                      value={copyOffsetZ}
                      decimals={2}
                      ariaLabel="Смещение Z"
                      testId="copy-offset-z"
                      className="w-full text-center text-xs font-semibold text-white"
                      inputClassName="w-16 text-center"
                      onCommit={setCopyOffsetZ}
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-[#cfd5e0]">
                  <input
                    type="checkbox"
                    checked={copyGroupResult}
                    onChange={(e) => setCopyGroupResult(e.target.checked)}
                    className="h-4 w-4 accent-[#e07b39]"
                  />
                  <span>Сгруппировать созданные копии</span>
                </label>
              </div>
            </>
          )}

          {tab === 'mirror' && (
            <>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#14161a] p-1">
                <button
                  type="button"
                  data-testid="mirror-mode-copy"
                  aria-pressed={mirrorCopy}
                  onClick={() => setMirrorCopy(true)}
                  className={`h-9 rounded-lg text-[11px] font-semibold transition-colors ${
                    mirrorCopy
                      ? 'bg-[#e07b39] text-[#121316]'
                      : 'text-[#b7beca] hover:bg-white/8 hover:text-white'
                  }`}
                >
                  Зеркальная копия
                </button>
                <button
                  type="button"
                  data-testid="mirror-mode-inplace"
                  aria-pressed={!mirrorCopy}
                  onClick={() => setMirrorCopy(false)}
                  className={`h-9 rounded-lg text-[11px] font-semibold transition-colors ${
                    !mirrorCopy
                      ? 'bg-[#e07b39] text-[#121316]'
                      : 'text-[#b7beca] hover:bg-white/8 hover:text-white'
                  }`}
                >
                  Отразить объект
                </button>
              </div>

              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#9aa3b2]">
                  Плоскость отражения
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {AXIS_OPTIONS.map((opt) => {
                    const active = mirrorAxis === opt.axis;
                    return (
                      <button
                        key={opt.axis}
                        type="button"
                        data-testid={`mirror-axis-${opt.axis}`}
                        aria-pressed={active}
                        onClick={() => {
                          setMirrorAxis(opt.axis);
                          if (mirrorOrigin === 'custom') {
                            setMirrorCustomCoord(getAxisCoord(sourcePosition, opt.axis));
                          }
                        }}
                        className={`flex h-10 flex-col items-center justify-center rounded-lg border text-[11px] font-semibold transition-colors ${
                          active
                            ? 'border-[#e07b39] bg-[#e07b39]/18 text-white'
                            : 'border-white/10 bg-white/[0.03] text-[#b7beca] hover:bg-white/8'
                        }`}
                      >
                        <span className={opt.accent}>{opt.planeLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#9aa3b2]">
                  Ось / точка плоскости
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'origin', label: 'Начало (0)' },
                      { id: 'center', label: 'Центр об.' },
                      { id: 'custom', label: 'Своя коорд.' },
                    ] as const
                  ).map((opt) => {
                    const active = mirrorOrigin === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`mirror-origin-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => setMirrorOrigin(opt.id)}
                        className={`h-9 rounded-lg border px-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-[#e07b39]/80 bg-[#e07b39]/18 text-white'
                            : 'border-white/10 bg-white/[0.03] text-[#b7beca] hover:bg-white/8'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {mirrorOrigin === 'custom' && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[#c7cdd8]">
                      Положение плоскости ({mirrorAxis.toUpperCase()}):
                    </span>
                    <EditableNumber
                      value={mirrorCustomCoord}
                      decimals={2}
                      suffix=" м"
                      ariaLabel="Координата плоскости зеркала"
                      testId="mirror-custom-coord"
                      className="w-20 rounded bg-white/[0.06] py-1 text-center text-xs font-semibold text-white"
                      inputClassName="w-20 text-center"
                      onCommit={setMirrorCustomCoord}
                    />
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-white/8 bg-[#14161a] px-3 py-2 text-[11px] leading-snug text-[#b7beca]">
                {mirrorCopy ? 'Будет создана зеркальная копия' : 'Объект будет отражён'} относительно плоскости{' '}
                <span className="font-mono-tabular font-semibold text-white">
                  {mirrorAxis.toUpperCase()} = {effectivePlaneCoord.toFixed(2)} м
                </span>
                . Нормали и масштаб сохраняются корректно.
              </div>
            </>
          )}

          {tab === 'multiply' && (
            <>
              {/* 4 Archicad Multiply Modes */}
              <div className="grid grid-cols-2 gap-1.5">
                {MULTIPLY_MODES.map((m) => {
                  const active = multiply.mode === m.mode;
                  return (
                    <button
                      key={m.mode}
                      type="button"
                      data-testid={`multiply-mode-${m.mode}`}
                      aria-pressed={active}
                      onClick={() => setMultiply((prev) => ({ ...prev, mode: m.mode }))}
                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#e07b39] bg-[#e07b39]/18 text-white'
                          : 'border-white/10 bg-white/[0.03] text-[#c3cad6] hover:bg-white/8'
                      }`}
                    >
                      <span className={active ? 'text-[#f5a96b]' : 'text-[#8d96a6]'}>
                        <MultiplyModeIcon mode={m.mode} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold leading-tight">
                          {m.label}
                        </span>
                        <span className="block truncate text-[10px] text-[#8d96a6]">
                          {m.hint}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Distribution Method for non-matrix modes */}
              {multiply.mode !== 'matrix' && (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#14161a] p-1">
                  {(
                    [
                      { id: 'increment', label: 'Приращение (шаг)' },
                      { id: 'spread', label: 'Распределение (всего)' },
                    ] as const
                  ).map((method: { id: MultiplyDistributionMethod; label: string }) => {
                    const active = multiply.method === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        data-testid={`multiply-method-${method.id}`}
                        aria-pressed={active}
                        onClick={() =>
                          setMultiply((prev) => ({ ...prev, method: method.id }))
                        }
                        className={`h-8 rounded-lg text-[11px] font-semibold transition-colors ${
                          active
                            ? 'bg-white/16 text-white ring-1 ring-[#e07b39]/70'
                            : 'text-[#9aa3b2] hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        {method.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Parameters */}
              {multiply.mode === 'drag' && (
                <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[#c7cdd8]">Количество копий</span>
                    <EditableNumber
                      value={multiply.count}
                      min={1}
                      max={MAX_LINEAR_COPIES}
                      decimals={0}
                      ariaLabel="Количество копий тиражирования"
                      testId="multiply-count"
                      className="w-16 rounded bg-white/[0.06] py-1 text-center text-xs font-semibold text-white"
                      inputClassName="w-16 text-center"
                      onCommit={(v) =>
                        setMultiply((prev) => ({
                          ...prev,
                          count: Math.max(1, Math.min(MAX_LINEAR_COPIES, Math.round(v))),
                        }))
                      }
                    />
                  </div>
                  <p className="text-[10px] text-[#8d96a6]">
                    {multiply.method === 'increment'
                      ? 'Шаг между соседними копиями:'
                      : 'Общее расстояние до последней копии:'}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="flex flex-col items-center rounded-lg bg-white/[0.04] px-1.5 py-1">
                      <span className="text-[10px] text-[#e68a8a]">ΔX (м)</span>
                      <EditableNumber
                        value={multiply.offsetX}
                        decimals={2}
                        ariaLabel="Шаг X"
                        testId="multiply-offset-x"
                        className="w-full text-center text-xs font-semibold text-white"
                        inputClassName="w-16 text-center"
                        onCommit={(v) => setMultiply((prev) => ({ ...prev, offsetX: v }))}
                      />
                    </div>
                    <div className="flex flex-col items-center rounded-lg bg-white/[0.04] px-1.5 py-1">
                      <span className="text-[10px] text-[#7ed68e]">ΔY (м)</span>
                      <EditableNumber
                        value={multiply.offsetY}
                        decimals={2}
                        ariaLabel="Шаг Y"
                        testId="multiply-offset-y"
                        className="w-full text-center text-xs font-semibold text-white"
                        inputClassName="w-16 text-center"
                        onCommit={(v) => setMultiply((prev) => ({ ...prev, offsetY: v }))}
                      />
                    </div>
                    <div className="flex flex-col items-center rounded-lg bg-white/[0.04] px-1.5 py-1">
                      <span className="text-[10px] text-[#7fb2ff]">ΔZ (м)</span>
                      <EditableNumber
                        value={multiply.offsetZ}
                        decimals={2}
                        ariaLabel="Шаг Z"
                        testId="multiply-offset-z"
                        className="w-full text-center text-xs font-semibold text-white"
                        inputClassName="w-16 text-center"
                        onCommit={(v) => setMultiply((prev) => ({ ...prev, offsetZ: v }))}
                      />
                    </div>
                  </div>
                </div>
              )}

              {(multiply.mode === 'rotate' || multiply.mode === 'elevate') && (
                <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[#c7cdd8]">Количество копий</span>
                    <EditableNumber
                      value={multiply.count}
                      min={1}
                      max={MAX_LINEAR_COPIES}
                      decimals={0}
                      ariaLabel="Количество копий"
                      testId="multiply-count"
                      className="w-16 rounded bg-white/[0.06] py-1 text-center text-xs font-semibold text-white"
                      inputClassName="w-16 text-center"
                      onCommit={(v) =>
                        setMultiply((prev) => ({
                          ...prev,
                          count: Math.max(1, Math.min(MAX_LINEAR_COPIES, Math.round(v))),
                        }))
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#c7cdd8]">
                      {multiply.method === 'increment' ? 'Угол шага' : 'Общий угол дуги'}
                    </span>
                    <EditableNumber
                      value={multiply.angleDeg}
                      min={-3600}
                      max={3600}
                      decimals={1}
                      suffix="°"
                      ariaLabel="Угол поворота"
                      testId="multiply-angle"
                      className="w-20 rounded bg-white/[0.06] py-1 text-center text-xs font-semibold text-white"
                      inputClassName="w-20 text-center"
                      onCommit={(v) => setMultiply((prev) => ({ ...prev, angleDeg: v }))}
                    />
                  </div>

                  {multiply.mode === 'elevate' && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#c7cdd8]">
                        {multiply.method === 'increment' ? 'Подъём на шаг' : 'Общий подъём'}
                      </span>
                      <EditableNumber
                        value={multiply.elevateStepY}
                        decimals={2}
                        suffix=" м"
                        ariaLabel="Подъём по высоте"
                        testId="multiply-elevate-y"
                        className="w-20 rounded bg-white/[0.06] py-1 text-center text-xs font-semibold text-white"
                        inputClassName="w-20 text-center"
                        onCommit={(v) =>
                          setMultiply((prev) => ({ ...prev, elevateStepY: v }))
                        }
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#c7cdd8]">Ось вращения</span>
                    <div className="flex gap-1">
                      {AXIS_OPTIONS.map((opt) => (
                        <button
                          key={opt.axis}
                          type="button"
                          onClick={() =>
                            setMultiply((prev) => ({ ...prev, axis: opt.axis }))
                          }
                          className={`h-7 w-9 rounded-md border text-[11px] font-semibold ${
                            multiply.axis === opt.axis
                              ? 'border-[#e07b39] bg-[#e07b39]/20 text-white'
                              : 'border-white/10 bg-white/[0.03] text-[#9aa3b2]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] text-[#9aa3b2]">Центр вращения</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'origin', label: 'Начало (0)' },
                          { id: 'object', label: 'Объект' },
                          { id: 'custom', label: 'Точка' },
                        ] as ReadonlyArray<{ id: RotateCenterMode; label: string }>
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setMultiply((prev) => ({ ...prev, rotateCenter: c.id }))
                          }
                          className={`h-8 rounded-lg border text-[11px] font-medium ${
                            multiply.rotateCenter === c.id
                              ? 'border-[#e07b39]/80 bg-[#e07b39]/18 text-white'
                              : 'border-white/10 bg-white/[0.03] text-[#b7beca]'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                    {multiply.rotateCenter === 'custom' && (
                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        <EditableNumber
                          value={multiply.centerX}
                          decimals={2}
                          ariaLabel="Центр X"
                          className="rounded bg-white/[0.05] py-1 text-center text-[11px] text-[#e68a8a]"
                          inputClassName="w-16 text-center"
                          onCommit={(v) => setMultiply((prev) => ({ ...prev, centerX: v }))}
                        />
                        <EditableNumber
                          value={multiply.centerY}
                          decimals={2}
                          ariaLabel="Центр Y"
                          className="rounded bg-white/[0.05] py-1 text-center text-[11px] text-[#7ed68e]"
                          inputClassName="w-16 text-center"
                          onCommit={(v) => setMultiply((prev) => ({ ...prev, centerY: v }))}
                        />
                        <EditableNumber
                          value={multiply.centerZ}
                          decimals={2}
                          ariaLabel="Центр Z"
                          className="rounded bg-white/[0.05] py-1 text-center text-[11px] text-[#7fb2ff]"
                          inputClassName="w-16 text-center"
                          onCommit={(v) => setMultiply((prev) => ({ ...prev, centerZ: v }))}
                        />
                      </div>
                    )}
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#cfd5e0]">
                    <input
                      type="checkbox"
                      checked={multiply.rotateObjects}
                      onChange={(e) =>
                        setMultiply((prev) => ({ ...prev, rotateObjects: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#e07b39]"
                    />
                    <span>Поворачивать сами копии по дуге</span>
                  </label>
                </div>
              )}

              {multiply.mode === 'matrix' && (
                <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <p className="text-[10px] text-[#8d96a6]">
                    Количество элементов (включая исходный) и шаг сетки:
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="space-y-1 rounded-lg bg-white/[0.04] p-1.5">
                      <span className="block text-[10px] font-semibold text-[#e68a8a]">Ось X</span>
                      <EditableNumber
                        value={multiply.countX}
                        min={1}
                        max={20}
                        decimals={0}
                        suffix=" шт"
                        ariaLabel="Количество по X"
                        testId="multiply-count-x"
                        className="w-full rounded bg-white/[0.05] py-0.5 text-center text-[11px] font-semibold text-white"
                        inputClassName="w-14 text-center"
                        onCommit={(v) =>
                          setMultiply((prev) => ({
                            ...prev,
                            countX: Math.max(1, Math.min(20, Math.round(v))),
                          }))
                        }
                      />
                      <EditableNumber
                        value={multiply.stepX}
                        decimals={2}
                        suffix=" м"
                        ariaLabel="Шаг по X"
                        testId="multiply-step-x"
                        className="w-full text-center text-[11px] text-[#cfd5e0]"
                        inputClassName="w-14 text-center"
                        onCommit={(v) => setMultiply((prev) => ({ ...prev, stepX: v }))}
                      />
                    </div>
                    <div className="space-y-1 rounded-lg bg-white/[0.04] p-1.5">
                      <span className="block text-[10px] font-semibold text-[#7ed68e]">Ось Y</span>
                      <EditableNumber
                        value={multiply.countY}
                        min={1}
                        max={20}
                        decimals={0}
                        suffix=" шт"
                        ariaLabel="Количество по Y"
                        testId="multiply-count-y"
                        className="w-full rounded bg-white/[0.05] py-0.5 text-center text-[11px] font-semibold text-white"
                        inputClassName="w-14 text-center"
                        onCommit={(v) =>
                          setMultiply((prev) => ({
                            ...prev,
                            countY: Math.max(1, Math.min(20, Math.round(v))),
                          }))
                        }
                      />
                      <EditableNumber
                        value={multiply.stepY}
                        decimals={2}
                        suffix=" м"
                        ariaLabel="Шаг по Y"
                        testId="multiply-step-y"
                        className="w-full text-center text-[11px] text-[#cfd5e0]"
                        inputClassName="w-14 text-center"
                        onCommit={(v) => setMultiply((prev) => ({ ...prev, stepY: v }))}
                      />
                    </div>
                    <div className="space-y-1 rounded-lg bg-white/[0.04] p-1.5">
                      <span className="block text-[10px] font-semibold text-[#7fb2ff]">Ось Z</span>
                      <EditableNumber
                        value={multiply.countZ}
                        min={1}
                        max={20}
                        decimals={0}
                        suffix=" шт"
                        ariaLabel="Количество по Z"
                        testId="multiply-count-z"
                        className="w-full rounded bg-white/[0.05] py-0.5 text-center text-[11px] font-semibold text-white"
                        inputClassName="w-14 text-center"
                        onCommit={(v) =>
                          setMultiply((prev) => ({
                            ...prev,
                            countZ: Math.max(1, Math.min(20, Math.round(v))),
                          }))
                        }
                      />
                      <EditableNumber
                        value={multiply.stepZ}
                        decimals={2}
                        suffix=" м"
                        ariaLabel="Шаг по Z"
                        testId="multiply-step-z"
                        className="w-full text-center text-[11px] text-[#cfd5e0]"
                        inputClassName="w-14 text-center"
                        onCommit={(v) => setMultiply((prev) => ({ ...prev, stepZ: v }))}
                      />
                    </div>
                  </div>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#cfd5e0]">
                <input
                  type="checkbox"
                  checked={multiply.groupResult}
                  onChange={(e) =>
                    setMultiply((prev) => ({ ...prev, groupResult: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#e07b39]"
                />
                <span>Объединить результат в группу</span>
              </label>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/10 px-4 py-3">
          <span className="font-mono-tabular text-[11px] text-[#9aa3b2]">
            {tab === 'copy'
              ? `Копий: ${copyCount}`
              : tab === 'mirror'
                ? mirrorCopy
                  ? 'Будет +1 копия'
                  : 'Без копии'
                : `Новых объектов: ${multiplyCount}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-9 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-semibold text-[#c7cdd8] hover:bg-white/10"
            >
              Отмена
            </button>
            <button
              type="button"
              data-testid="copy-dialog-apply-btn"
              disabled={tab === 'multiply' && multiplyCount === 0}
              onClick={handleApply}
              className="h-9 rounded-xl bg-[#e07b39] px-4 text-xs font-semibold text-[#121316] transition-colors hover:bg-[#ea8a4b] disabled:opacity-45"
            >
              Применить
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
