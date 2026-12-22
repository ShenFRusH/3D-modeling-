import {
  ArrowLeftRight,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  PencilRuler,
  RotateCcw,
  Unlock,
  Video,
  X,
} from 'lucide-react';
import {
  VIEW_PRESETS,
  getSectionNormalAnglesDeg,
  getSectionPlaneSignedOffset,
  type CameraProjectionMode,
  type CameraViewPreset,
  type SectionPlaneState,
} from '../core/tools/sectionPlane';
import { EditableNumber } from './EditableNumber';

interface ViewsSectionPanelProps {
  activeView: CameraViewPreset | 'section' | null;
  projectionMode: CameraProjectionMode;
  cameraLockedToObject: boolean;
  hasSelectedObject: boolean;
  sectionPlane: SectionPlaneState;
  avoidOutliner?: boolean;
  onSelectViewPreset: (preset: CameraViewPreset) => void;
  onAlignToSection: () => void;
  onProjectionModeChange: (mode: CameraProjectionMode) => void;
  onFocusObjectCenter: () => void;
  onToggleCameraLock: () => void;
  onResetCamera: () => void;
  onToggleSectionEnabled: () => void;
  onSelectSectionAxis: (axis: 'x' | 'y' | 'z') => void;
  onFlipSection: () => void;
  onSectionOffsetChange: (offset: number) => void;
  onSectionAnglesChange: (yawDeg: number, pitchDeg: number) => void;
  onToggleShowSectionPlane: () => void;
  onToggleSectionDrawMode: () => void;
  onClose: () => void;
}

export function ViewsSectionPanel({
  activeView,
  projectionMode,
  cameraLockedToObject,
  hasSelectedObject,
  sectionPlane,
  avoidOutliner = false,
  onSelectViewPreset,
  onAlignToSection,
  onProjectionModeChange,
  onFocusObjectCenter,
  onToggleCameraLock,
  onResetCamera,
  onToggleSectionEnabled,
  onSelectSectionAxis,
  onFlipSection,
  onSectionOffsetChange,
  onSectionAnglesChange,
  onToggleShowSectionPlane,
  onToggleSectionDrawMode,
  onClose,
}: ViewsSectionPanelProps) {
  const offset = getSectionPlaneSignedOffset(sectionPlane);
  const { yawDeg, pitchDeg } = getSectionNormalAnglesDeg(sectionPlane);

  return (
    <section
      aria-label="Виды и плоскость вида"
      data-testid="views-popover"
      className={`fixed right-2.5 top-[112px] z-40 max-h-[calc(100vh-230px)] w-[min(316px,calc(100vw-20px))] overflow-y-auto rounded-xl border border-white/12 bg-[#1b1d22]/98 p-3.5 shadow-2xl md:right-4 md:top-[126px] md:max-h-[calc(100vh-198px)] xl:top-[68px] xl:max-h-[calc(100vh-146px)] ${
        avoidOutliner ? 'xl:right-[324px]' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Video className="h-4 w-4 text-[#e07b39]" />
          <h2 className="text-sm font-semibold text-[#edf0f5]">Виды и плоскость</h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onResetCamera}
            aria-label="Сбросить камеру"
            title="Сбросить камеру в исходное положение"
            className="flex h-8 items-center gap-1 rounded-lg bg-white/[0.06] px-2 text-[11px] font-medium text-[#cfd5e0] transition-colors hover:bg-white/12 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Сброс</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть виды и плоскость вида"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa3b2] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Camera center lock & focus */}
      <div className="mt-3 space-y-2 border-b border-white/10 pb-3">
        <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#9aa3b2]">
          Центр фигуры
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="focus-object-center-btn"
            disabled={!hasSelectedObject}
            onClick={onFocusObjectCenter}
            className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2 text-xs font-medium text-[#e1e5ec] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#38bdf8]" />
            <span>К центру</span>
          </button>

          <button
            type="button"
            data-testid="camera-lock-center-btn"
            disabled={!hasSelectedObject && !cameraLockedToObject}
            aria-pressed={cameraLockedToObject}
            onClick={onToggleCameraLock}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              cameraLockedToObject
                ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-[#bae6fd]'
                : 'border-white/10 bg-white/[0.04] text-[#c3cad6] hover:bg-white/10'
            }`}
          >
            {cameraLockedToObject ? (
              <Lock className="h-3.5 w-3.5 text-[#38bdf8]" />
            ) : (
              <Unlock className="h-3.5 w-3.5 text-[#9aa3b2]" />
            )}
            <span>Привязать</span>
          </button>
        </div>
        <p className="text-[11px] leading-snug text-[#8d96a6]">
          {cameraLockedToObject
            ? 'Камера вращается вокруг геометрического центра выбранной фигуры.'
            : 'Фиксирует точку вращения камеры на центре выбранного объекта.'}
        </p>
      </div>

      {/* Standard Views + Projection */}
      <div className="mt-3 space-y-2 border-b border-white/10 pb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#9aa3b2]">
            Стандартные виды
          </span>
          <div
            role="group"
            aria-label="Тип проекции камеры"
            className="flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5"
          >
            <button
              type="button"
              data-testid="proj-perspective-btn"
              aria-pressed={projectionMode === 'perspective'}
              onClick={() => onProjectionModeChange('perspective')}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                projectionMode === 'perspective'
                  ? 'bg-[#e07b39] text-[#121316]'
                  : 'text-[#b7beca] hover:text-white'
              }`}
            >
              Персп.
            </button>
            <button
              type="button"
              data-testid="proj-ortho-btn"
              aria-pressed={projectionMode === 'ortho'}
              onClick={() => onProjectionModeChange('ortho')}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                projectionMode === 'ortho'
                  ? 'bg-[#e07b39] text-[#121316]'
                  : 'text-[#b7beca] hover:text-white'
              }`}
            >
              Орто
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {VIEW_PRESETS.map((preset) => {
            const active = activeView === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`view-preset-${preset.id}`}
                aria-pressed={active}
                onClick={() => onSelectViewPreset(preset.id)}
                className={`h-9 rounded-lg border px-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#e07b39] bg-[#e07b39]/22 text-[#f5a96b]'
                    : 'border-white/10 bg-white/[0.04] text-[#cfd5e0] hover:bg-white/10'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* View Plane Controls (non-clipping orientation guide) */}
      <div className="mt-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#9aa3b2]">
            Плоскость вида
          </span>
          <button
            type="button"
            data-testid="section-toggle-btn"
            aria-pressed={sectionPlane.enabled}
            onClick={onToggleSectionEnabled}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              sectionPlane.enabled
                ? 'bg-[#e07b39] text-[#121316]'
                : 'bg-white/8 text-[#b7beca] hover:bg-white/14'
            }`}
          >
            {sectionPlane.enabled ? 'Вкл' : 'Выкл'}
          </button>
        </div>

        <button
          type="button"
          data-testid="section-draw-btn"
          aria-pressed={sectionPlane.drawMode}
          onClick={onToggleSectionDrawMode}
          className={`flex h-10 w-full items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
            sectionPlane.drawMode
              ? 'border-[#38bdf8] bg-[#38bdf8]/22 text-[#e0f2fe]'
              : 'border-[#38bdf8]/40 bg-[#38bdf8]/10 text-[#bae6fd] hover:bg-[#38bdf8]/18'
          }`}
        >
          <PencilRuler className="h-4 w-4 text-[#38bdf8]" />
          <span>
            {sectionPlane.drawMode ? 'Отменить рисование' : 'Провести плоскость на экране'}
          </span>
        </button>

        <button
          type="button"
          data-testid="view-preset-section"
          disabled={!sectionPlane.enabled}
          aria-pressed={activeView === 'section'}
          onClick={onAlignToSection}
          title="Повернуть камеру перпендикулярно выбранной плоскости"
          className={`flex h-9 w-full items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
            activeView === 'section'
              ? 'border-[#38bdf8] bg-[#38bdf8]/22 text-[#bae6fd]'
              : 'border-white/10 bg-white/[0.04] text-[#cfd5e0] hover:bg-white/10'
          }`}
        >
          <Compass className="h-4 w-4 text-[#38bdf8]" />
          <span>Смотреть по плоскости</span>
        </button>

        {/* Axis presets & Flip */}
        <div className="flex items-center gap-1.5">
          {(['x', 'y', 'z'] as const).map((axis) => {
            const active = sectionPlane.enabled && sectionPlane.axis === axis;
            return (
              <button
                key={axis}
                type="button"
                data-testid={`section-axis-${axis}`}
                aria-pressed={active}
                onClick={() => onSelectSectionAxis(axis)}
                className={`h-9 flex-1 rounded-lg border text-xs font-bold uppercase transition-colors ${
                  active
                    ? 'border-[#e07b39] bg-[#e07b39]/22 text-[#f5a96b]'
                    : 'border-white/10 bg-white/[0.04] text-[#cfd5e0] hover:bg-white/10'
                }`}
              >
                {axis}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="section-flip-btn"
            disabled={!sectionPlane.enabled}
            onClick={onFlipSection}
            aria-label="Повернуть сторону взгляда"
            title="Смотреть с противоположной стороны плоскости"
            className="flex h-9 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-xs font-medium text-[#cfd5e0] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Сторона</span>
          </button>
        </div>

        {/* Offset slider + EditableNumber */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#cfd5e0]">Смещение (м)</span>
            <EditableNumber
              value={offset}
              min={-25}
              max={25}
              decimals={2}
              ariaLabel="Смещение плоскости вида"
              testId="section-offset-value"
              className="rounded-md bg-white/[0.06] px-2 py-0.5 text-xs font-semibold text-white"
              inputClassName="w-16 text-center"
              onCommit={onSectionOffsetChange}
            />
          </div>
          <input
            type="range"
            min={-4}
            max={4}
            step={0.02}
            value={Math.max(-4, Math.min(4, offset))}
            aria-label="Сдвиг плоскости вида"
            onChange={(e) => onSectionOffsetChange(Number(e.target.value))}
            className="h-6 w-full cursor-pointer accent-[#e07b39]"
          />
        </div>

        {/* Angle sliders */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#b7beca]">Поворот</span>
              <span className="font-mono-tabular text-[#edf0f5]">
                {Math.round(yawDeg)}°
              </span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={yawDeg}
              aria-label="Поворот плоскости вида"
              onChange={(e) => onSectionAnglesChange(Number(e.target.value), pitchDeg)}
              className="h-5 w-full cursor-pointer accent-[#38bdf8]"
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#b7beca]">Наклон</span>
              <span className="font-mono-tabular text-[#edf0f5]">
                {Math.round(pitchDeg)}°
              </span>
            </div>
            <input
              type="range"
              min={-89}
              max={89}
              step={1}
              value={pitchDeg}
              aria-label="Наклон плоскости вида"
              onChange={(e) => onSectionAnglesChange(yawDeg, Number(e.target.value))}
              className="h-5 w-full cursor-pointer accent-[#38bdf8]"
            />
          </div>
        </div>

        {/* Show plane guide toggle */}
        <button
          type="button"
          data-testid="section-show-plane-btn"
          aria-pressed={sectionPlane.showPlane}
          onClick={onToggleShowSectionPlane}
          className="flex h-9 w-full items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-2.5 text-xs font-medium text-[#cfd5e0] transition-colors hover:bg-white/[0.07]"
        >
          <span className="flex items-center gap-2">
            {sectionPlane.showPlane ? (
              <Eye className="h-3.5 w-3.5 text-[#38bdf8]" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-[#8d96a6]" />
            )}
            <span>Показывать плоскость и ручку</span>
          </span>
          <span
            className={`text-[11px] font-semibold ${
              sectionPlane.showPlane ? 'text-[#38bdf8]' : 'text-[#8d96a6]'
            }`}
          >
            {sectionPlane.showPlane ? 'Да' : 'Нет'}
          </span>
        </button>

        <p className="text-[11px] leading-snug text-[#8d96a6]">
          Плоскость задаёт направление взгляда и не скрывает части объекта. Перетащите оранжевую стрелку в сцене для сдвига.
        </p>
      </div>
    </section>
  );
}
