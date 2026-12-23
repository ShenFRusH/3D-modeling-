import { Compass, Globe, RotateCcw, Sparkles } from 'lucide-react';
import {
  resolveTransformSpace,
  type GizmoMode,
  type TransformSpace,
} from '../core/tools/gizmoMath';
import { EditableNumber } from './EditableNumber';

export interface SettingsContentProps {
  transformSpace: TransformSpace;
  gizmoMode: GizmoMode;
  gizmoSizeScale: number;
  cameraSensitivity: number;
  autosaveEnabled: boolean;
  onTransformSpaceChange: (space: TransformSpace) => void;
  onGizmoSizeScaleChange: (scale: number) => void;
  onCameraSensitivityChange: (sens: number) => void;
  onToggleAutosave: () => void;
  onResetSettings: () => void;
}

const SPACE_OPTIONS: ReadonlyArray<{
  value: TransformSpace;
  title: string;
  description: string;
}> = [
  {
    value: 'auto',
    title: 'Авто',
    description: 'Перемещение — мир, поворот и масштаб — оси объекта',
  },
  {
    value: 'local',
    title: 'Локальные',
    description: 'Все инструменты работают по осям выбранного объекта',
  },
  {
    value: 'world',
    title: 'Мировые',
    description: 'Оси гизмо всегда выровнены по мировым X / Y / Z',
  },
];

function SpaceIcon({ space }: { space: TransformSpace }) {
  switch (space) {
    case 'auto':
      return <Sparkles className="h-4 w-4 shrink-0" />;
    case 'local':
      return <Compass className="h-4 w-4 shrink-0" />;
    case 'world':
      return <Globe className="h-4 w-4 shrink-0" />;
  }
}

export function SettingsContent({
  transformSpace,
  gizmoMode,
  gizmoSizeScale,
  cameraSensitivity,
  autosaveEnabled,
  onTransformSpaceChange,
  onGizmoSizeScaleChange,
  onCameraSensitivityChange,
  onToggleAutosave,
  onResetSettings,
}: SettingsContentProps) {
  const effectiveSpace = resolveTransformSpace(transformSpace, gizmoMode);

  return (
    <div data-testid="menu-settings-view" className="space-y-4">
      {/* Coordinate Space / Axis Orientation */}
      <div>
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#cfd5e0]">Ориентация осей</span>
          <span className="font-mono-tabular text-[11px] text-[#f0a56f]">
            {effectiveSpace === 'local' ? 'Лок. оси' : 'Мир. оси'}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Выбор системы координат"
          className="mt-2 flex flex-col gap-1.5"
        >
          {SPACE_OPTIONS.map((opt) => {
            const active = transformSpace === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`settings-space-${opt.value}`}
                onClick={() => onTransformSpaceChange(opt.value)}
                className={`flex items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07b39] ${
                  active
                    ? 'border-[#e07b39]/70 bg-[#e07b39]/14 text-white'
                    : 'border-white/8 bg-white/[0.03] text-[#c3cad6] hover:bg-white/[0.07]'
                }`}
              >
                <span className={`mt-0.5 ${active ? 'text-[#f0a56f]' : 'text-[#8d96a6]'}`}>
                  <SpaceIcon space={opt.value} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold">{opt.title}</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-[#949dad]">
                    {opt.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Gizmo size & Camera sensitivity */}
      <div className="space-y-3 border-t border-white/10 pt-3">
        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#cfd5e0]">Размер гизмо</span>
            <EditableNumber
              value={gizmoSizeScale}
              min={0.2}
              max={5.0}
              minAbs={0.001}
              decimals={2}
              suffix="×"
              ariaLabel="Размер гизмо (ввод вручную)"
              testId="settings-gizmo-scale"
              className="text-xs text-[#e8eaee]"
              onCommit={onGizmoSizeScaleChange}
            />
          </div>
          <input
            type="range"
            aria-label="Размер гизмо"
            min={0.7}
            max={1.6}
            step={0.05}
            value={Math.max(0.7, Math.min(1.6, gizmoSizeScale))}
            onChange={(e) => onGizmoSizeScaleChange(Number(e.target.value))}
            className="mt-1.5 h-1.5 w-full cursor-pointer accent-[#e07b39]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#cfd5e0]">Чувствительность камеры</span>
            <EditableNumber
              value={cameraSensitivity}
              min={0.1}
              max={5.0}
              minAbs={0.001}
              decimals={2}
              suffix="×"
              ariaLabel="Чувствительность камеры (ввод вручную)"
              testId="settings-camera-sens"
              className="text-xs text-[#e8eaee]"
              onCommit={onCameraSensitivityChange}
            />
          </div>
          <input
            type="range"
            aria-label="Чувствительность камеры"
            min={0.5}
            max={2.0}
            step={0.05}
            value={Math.max(0.5, Math.min(2.0, cameraSensitivity))}
            onChange={(e) => onCameraSensitivityChange(Number(e.target.value))}
            className="mt-1.5 h-1.5 w-full cursor-pointer accent-[#e07b39]"
          />
        </div>
      </div>

      {/* Autosave & reset */}
      <div className="space-y-2.5 border-t border-white/10 pt-3">
        <button
          type="button"
          role="switch"
          aria-checked={autosaveEnabled}
          onClick={onToggleAutosave}
          className="flex w-full items-center justify-between gap-3 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.07]"
        >
          <div>
            <span className="block text-xs font-semibold text-[#e1e5ec]">Автосохранение черновика</span>
            <span className="mt-0.5 block text-[11px] text-[#949dad]">
              Сохранять копию сцены в памяти устройства
            </span>
          </div>
          <span
            className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
              autosaveEnabled ? 'bg-[#e07b39]' : 'bg-white/15'
            }`}
          >
            <span
              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                autosaveEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
              }`}
            />
          </span>
        </button>

        <button
          type="button"
          onClick={onResetSettings}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] text-xs font-medium text-[#c5ccd8] transition-colors hover:bg-white/10 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Сбросить настройки по умолчанию</span>
        </button>
      </div>
    </div>
  );
}
