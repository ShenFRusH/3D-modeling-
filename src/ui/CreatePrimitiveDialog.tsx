import { useState } from 'react';
import { X } from 'lucide-react';
import {
  PRIMITIVE_CATALOG,
  getDefaultPrimitiveParams,
  type PrimitiveParams,
  type PrimitiveType,
} from '../core/mesh/primitives';
import { TEXTURE_PRESETS, type TexturePreset } from '../core/scene/material';
import { MATERIAL_COLOR_SWATCHES, hexToRgb, rgbToHex } from './colorUtils';

export interface CreatePrimitiveConfirmPayload {
  type: PrimitiveType;
  name: string;
  params: PrimitiveParams;
  baseColor: [number, number, number];
  texturePreset: TexturePreset;
}

interface CreatePrimitiveDialogProps {
  primitiveType: PrimitiveType;
  defaultName: string;
  onCancel: () => void;
  onConfirm: (payload: CreatePrimitiveConfirmPayload) => void;
}

interface NumericFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  integer?: boolean;
  testId: string;
  onChange: (next: number) => void;
}

function ParamNumericInput({
  label,
  value,
  min,
  max,
  integer = false,
  testId,
  onChange,
}: NumericFieldProps) {
  const [text, setText] = useState(String(value));

  const handleChange = (raw: string) => {
    setText(raw);
    const normalized = raw.trim().replace(',', '.');
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || normalized === '' || normalized === '-' || normalized === '.') {
      return;
    }
    const clamped = Math.max(min, Math.min(max, integer ? Math.round(parsed) : parsed));
    onChange(clamped);
  };

  const handleBlur = () => {
    const normalized = text.trim().replace(',', '.');
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || normalized === '') {
      setText(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, integer ? Math.round(parsed) : parsed));
    onChange(clamped);
    setText(String(clamped));
  };

  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-[#c3cad6]">{label}</span>
      <input
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        data-testid={testId}
        aria-label={label}
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        className="font-mono-tabular h-10 w-full rounded-lg border border-white/12 bg-[#121418] px-3 text-sm font-medium text-white outline-none focus:border-[#e07b39]"
      />
    </label>
  );
}

export function CreatePrimitiveDialog({
  primitiveType,
  defaultName,
  onCancel,
  onConfirm,
}: CreatePrimitiveDialogProps) {
  const meta = PRIMITIVE_CATALOG.find((p) => p.type === primitiveType)!;
  const [name, setName] = useState(defaultName);
  const [params, setParams] = useState<PrimitiveParams>(() =>
    getDefaultPrimitiveParams(primitiveType),
  );
  const [baseColor, setBaseColor] = useState<[number, number, number]>([...meta.defaultColor]);
  const [texturePreset, setTexturePreset] = useState<TexturePreset>('none');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm({
      type: primitiveType,
      name: name.trim() || defaultName,
      params,
      baseColor,
      texturePreset,
    });
  };

  const colorHex = rgbToHex(baseColor);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Создание примитива: ${meta.labelRu}`}
        data-testid="create-primitive-dialog"
        className="w-full max-w-[380px] rounded-2xl border border-white/12 bg-[#1b1d22] p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="text-base font-semibold text-[#edf0f5]">
            Добавить: {meta.labelRu}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Закрыть окно создания"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-3 space-y-3.5">
          {/* Name */}
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-[#c3cad6]">Название</span>
            <input
              type="text"
              data-testid="create-primitive-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10 w-full rounded-lg border border-white/12 bg-[#121418] px-3 text-sm text-white outline-none focus:border-[#e07b39]"
            />
          </label>

          {/* Dimensions & Geometry Params */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-[#9aa3b2]">Размеры и параметры</p>
            {params.type === 'cube' && (
              <div className="grid grid-cols-3 gap-2">
                <ParamNumericInput
                  label="Ширина"
                  value={params.width}
                  min={0.001}
                  max={100}
                  testId="create-param-width"
                  onChange={(v) => setParams({ ...params, width: v })}
                />
                <ParamNumericInput
                  label="Высота"
                  value={params.height}
                  min={0.001}
                  max={100}
                  testId="create-param-height"
                  onChange={(v) => setParams({ ...params, height: v })}
                />
                <ParamNumericInput
                  label="Глубина"
                  value={params.depth}
                  min={0.001}
                  max={100}
                  testId="create-param-depth"
                  onChange={(v) => setParams({ ...params, depth: v })}
                />
              </div>
            )}

            {params.type === 'plane' && (
              <div className="grid grid-cols-2 gap-2">
                <ParamNumericInput
                  label="Ширина"
                  value={params.width}
                  min={0.001}
                  max={100}
                  testId="create-param-width"
                  onChange={(v) => setParams({ ...params, width: v })}
                />
                <ParamNumericInput
                  label="Глубина"
                  value={params.depth}
                  min={0.001}
                  max={100}
                  testId="create-param-depth"
                  onChange={(v) => setParams({ ...params, depth: v })}
                />
              </div>
            )}

            {params.type === 'sphere' && (
              <div className="grid grid-cols-3 gap-2">
                <ParamNumericInput
                  label="Радиус"
                  value={params.radius}
                  min={0.001}
                  max={100}
                  testId="create-param-radius"
                  onChange={(v) => setParams({ ...params, radius: v })}
                />
                <ParamNumericInput
                  label="Сегменты"
                  value={params.segments}
                  min={6}
                  max={64}
                  integer
                  testId="create-param-segments"
                  onChange={(v) => setParams({ ...params, segments: v })}
                />
                <ParamNumericInput
                  label="Кольца"
                  value={params.rings}
                  min={4}
                  max={48}
                  integer
                  testId="create-param-rings"
                  onChange={(v) => setParams({ ...params, rings: v })}
                />
              </div>
            )}

            {params.type === 'cylinder' && (
              <div className="grid grid-cols-3 gap-2">
                <ParamNumericInput
                  label="Радиус"
                  value={params.radius}
                  min={0.001}
                  max={100}
                  testId="create-param-radius"
                  onChange={(v) => setParams({ ...params, radius: v })}
                />
                <ParamNumericInput
                  label="Высота"
                  value={params.height}
                  min={0.001}
                  max={100}
                  testId="create-param-height"
                  onChange={(v) => setParams({ ...params, height: v })}
                />
                <ParamNumericInput
                  label="Сегменты"
                  value={params.segments}
                  min={3}
                  max={64}
                  integer
                  testId="create-param-segments"
                  onChange={(v) => setParams({ ...params, segments: v })}
                />
              </div>
            )}

            {params.type === 'torus' && (
              <div className="grid grid-cols-2 gap-2">
                <ParamNumericInput
                  label="Радиус"
                  value={params.majorRadius}
                  min={0.001}
                  max={100}
                  testId="create-param-major-radius"
                  onChange={(v) => setParams({ ...params, majorRadius: v })}
                />
                <ParamNumericInput
                  label="Толщина"
                  value={params.minorRadius}
                  min={0.001}
                  max={50}
                  testId="create-param-minor-radius"
                  onChange={(v) => setParams({ ...params, minorRadius: v })}
                />
                <ParamNumericInput
                  label="Сегменты"
                  value={params.majorSegments}
                  min={6}
                  max={64}
                  integer
                  testId="create-param-major-segments"
                  onChange={(v) => setParams({ ...params, majorSegments: v })}
                />
                <ParamNumericInput
                  label="Кольца"
                  value={params.minorSegments}
                  min={4}
                  max={48}
                  integer
                  testId="create-param-minor-segments"
                  onChange={(v) => setParams({ ...params, minorSegments: v })}
                />
              </div>
            )}
          </div>

          {/* Material: Color & Texture */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#c3cad6]">Цвет</span>
              <div className="flex items-center gap-1.5">
                {MATERIAL_COLOR_SWATCHES.slice(0, 6).map((sw) => {
                  const hex = rgbToHex(sw.rgb);
                  const active = hex.toLowerCase() === colorHex.toLowerCase();
                  return (
                    <button
                      key={sw.label}
                      type="button"
                      onClick={() => setBaseColor([...sw.rgb])}
                      aria-label={sw.label}
                      title={sw.label}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border transition-transform ${
                        active
                          ? 'scale-110 border-[#e07b39] ring-1 ring-[#e07b39]'
                          : 'border-white/20 hover:scale-105'
                      }`}
                    >
                      <svg className="h-5 w-5" viewBox="0 0 20 20" aria-hidden="true">
                        <circle cx="10" cy="10" r="9" fill={hex} />
                      </svg>
                    </button>
                  );
                })}
                <input
                  type="color"
                  aria-label="Выбрать произвольный цвет"
                  value={colorHex}
                  onChange={(e) => setBaseColor(hexToRgb(e.target.value))}
                  className="h-7 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#c3cad6]">Текстура</span>
              <select
                aria-label="Текстура при создании"
                data-testid="create-param-texture"
                value={texturePreset}
                onChange={(e) => setTexturePreset(e.target.value as TexturePreset)}
                className="h-9 rounded-lg border border-white/12 bg-[#121418] px-2.5 text-xs font-medium text-white outline-none focus:border-[#e07b39]"
              >
                {TEXTURE_PRESETS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.labelRu}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-10 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-xs font-semibold text-[#c7cdd8] transition-colors hover:bg-white/10"
            >
              Отмена
            </button>
            <button
              type="submit"
              data-testid="confirm-create-primitive"
              className="h-10 rounded-xl bg-[#e07b39] px-5 text-xs font-semibold text-[#121316] transition-colors hover:bg-[#ea8a4b]"
            >
              Создать
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
