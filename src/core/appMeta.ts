/**
 * Pure application metadata and filename/version helpers.
 * Safe to import in both Vite browser bundles and Node unit tests.
 */

export const APP_NAME = 'Форма3D';
export const DEFAULT_PROJECT_NAME = 'Новый проект';
export const PROJECT_FILE_EXTENSION = '.f3d';
export const PROJECT_FORMAT_ID = 'forma3d-project';
export const PROJECT_FORMAT_VERSION = 1;

function readEnvString(key: string): string {
  try {
    const meta = import.meta as unknown as { env?: Record<string, unknown> };
    const val = meta?.env?.[key];
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

export const APP_VERSION: string = readEnvString('VITE_APP_VERSION') || '0.1.0';
export const UPDATE_CHECK_URL: string =
  readEnvString('VITE_UPDATE_CHECK_URL') ||
  'https://api.github.com/repos/ShenFRusH/3D-modeling-/releases?per_page=10';

/**
 * Compares two semver-like strings (e.g. "v0.1.2" vs "0.1.10").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const parse = (raw: string): number[] => {
    const cleaned = raw.trim().replace(/^v/i, '').split('-')[0] ?? '';
    return cleaned
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      });
  };
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Produces a safe downloadable filename while keeping Cyrillic letters readable.
 */
export function sanitizeFileName(name: string, extension: string): string {
  const normalizedExt = extension.startsWith('.') ? extension : `.${extension}`;
  const trimmed = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '');
  const base = trimmed.length > 0 ? trimmed : 'forma3d-scene';
  if (base.toLowerCase().endsWith(normalizedExt.toLowerCase())) {
    return base;
  }
  return `${base}${normalizedExt}`;
}

export function stripFileExtension(fileName: string): string {
  const base = fileName.trim().split(/[\\/]/).pop() ?? fileName.trim();
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(0, idx) : base;
}
