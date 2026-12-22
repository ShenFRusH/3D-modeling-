export interface ColorSwatch {
  label: string;
  rgb: [number, number, number];
}

export const MATERIAL_COLOR_SWATCHES: readonly ColorSwatch[] = [
  { label: 'Серый графит', rgb: [0.66, 0.69, 0.74] },
  { label: 'Тёплый песок', rgb: [0.80, 0.73, 0.60] },
  { label: 'Терракота', rgb: [0.78, 0.45, 0.34] },
  { label: 'Сталь', rgb: [0.44, 0.57, 0.74] },
  { label: 'Шалфей', rgb: [0.45, 0.64, 0.52] },
  { label: 'Охра', rgb: [0.82, 0.66, 0.34] },
  { label: 'Тёмный сланец', rgb: [0.30, 0.33, 0.38] },
  { label: 'Светлая глина', rgb: [0.88, 0.87, 0.84] },
];

export function rgbToHex(rgb: readonly [number, number, number]): string {
  const toByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rgb[0])}${toByte(rgb[1])}${toByte(rgb[2])}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.7, 0.72, 0.76];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return [0.7, 0.72, 0.76];
  }
  return [r / 255, g / 255, b / 255];
}
