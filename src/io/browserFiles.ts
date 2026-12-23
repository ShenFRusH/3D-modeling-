import type { TransformSpace } from '../core/tools/gizmoMath';
import {
  createDefaultHudLayoutState,
  mergeStoredHudLayout,
  type HudLayoutState,
} from '../core/ui/hudLayout';

/**
 * Browser/WebView file download, upload, autosave draft, recent projects,
 * and UI preference persistence helpers. All storage calls are guarded against
 * quota and privacy-mode exceptions.
 */

const AUTOSAVE_KEY = 'forma3d.autosave.v1';
const RECENTS_KEY = 'forma3d.recents.v1';
const PREFS_KEY = 'forma3d.prefs.v1';
const HUD_LAYOUT_KEY = 'forma3d.hudLayout.v1';
const MAX_RECENTS = 5;

export interface RecentProjectEntry {
  id: string;
  name: string;
  savedAt: string;
  objectCount: number;
  json: string;
}

export interface StoredAppPrefs {
  transformSpace?: TransformSpace;
  gizmoSizeScale?: number;
  cameraSensitivity?: number;
  autosaveEnabled?: boolean;
  showGrid?: boolean;
  showAxes?: boolean;
  gridStep?: number;
}

export function triggerBlobDownload(data: BlobPart, fileName: string, mimeType: string): void {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadTextFile(text: string, fileName: string, mimeType = 'text/plain;charset=utf-8'): void {
  triggerBlobDownload(text, fileName, mimeType);
}

export function downloadBinaryFile(bytes: Uint8Array, fileName: string, mimeType = 'application/octet-stream'): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  triggerBlobDownload(copy.buffer, fileName, mimeType);
}

export function saveAutosaveDraft(projectName: string, json: string, savedAt: string): boolean {
  try {
    const payload = JSON.stringify({ projectName, json, savedAt });
    window.localStorage.setItem(AUTOSAVE_KEY, payload);
    return true;
  } catch {
    return false;
  }
}

export function loadAutosaveDraft(): { projectName: string; json: string; savedAt: string } | null {
  try {
    const raw = window.localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { projectName?: unknown; json?: unknown; savedAt?: unknown };
    if (typeof parsed.json !== 'string' || typeof parsed.projectName !== 'string') return null;
    return {
      projectName: parsed.projectName,
      json: parsed.json,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearAutosaveDraft(): void {
  try {
    window.localStorage.removeItem(AUTOSAVE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function loadRecentProjects(): RecentProjectEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (item): item is RecentProjectEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RecentProjectEntry).id === 'string' &&
        typeof (item as RecentProjectEntry).name === 'string' &&
        typeof (item as RecentProjectEntry).savedAt === 'string' &&
        typeof (item as RecentProjectEntry).objectCount === 'number' &&
        typeof (item as RecentProjectEntry).json === 'string',
    );
  } catch {
    return [];
  }
}

export function pushRecentProject(entry: Omit<RecentProjectEntry, 'id'>): RecentProjectEntry[] {
  const existing = loadRecentProjects().filter((r) => r.name !== entry.name);
  const next: RecentProjectEntry[] = [
    {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    },
    ...existing,
  ].slice(0, MAX_RECENTS);
  try {
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // Drop oldest if localStorage quota is tight.
    try {
      window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next.slice(0, 2)));
    } catch {
      // ignore
    }
  }
  return next;
}

export function loadAppPrefs(): StoredAppPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as StoredAppPrefs) : {};
  } catch {
    return {};
  }
}

export function saveAppPrefs(prefs: StoredAppPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function loadHudLayout(): HudLayoutState {
  try {
    const raw = window.localStorage.getItem(HUD_LAYOUT_KEY);
    if (!raw) return createDefaultHudLayoutState();
    const parsed = JSON.parse(raw) as unknown;
    return mergeStoredHudLayout(parsed);
  } catch {
    return createDefaultHudLayoutState();
  }
}

export function saveHudLayout(layout: HudLayoutState): void {
  try {
    window.localStorage.setItem(HUD_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // ignore storage errors
  }
}
