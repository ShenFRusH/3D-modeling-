import { compareSemver } from '../appMeta';

export type UpdateCheckStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'up-to-date'; currentVersion: string; latestVersion: string; checkedAt: string }
  | {
      state: 'available';
      currentVersion: string;
      latestVersion: string;
      url?: string;
      notes?: string;
      checkedAt: string;
    }
  | { state: 'unconfigured'; currentVersion: string; message: string }
  | { state: 'error'; currentVersion: string; message: string };

function extractApkDownloadUrl(obj: Record<string, unknown>): string | undefined {
  if (!Array.isArray(obj.assets)) return undefined;
  for (const asset of obj.assets) {
    if (!asset || typeof asset !== 'object') continue;
    const a = asset as Record<string, unknown>;
    const name = typeof a.name === 'string' ? a.name.toLowerCase() : '';
    const dl =
      typeof a.browser_download_url === 'string' ? a.browser_download_url : undefined;
    if (dl && name.endsWith('.apk')) {
      return dl;
    }
  }
  return undefined;
}

function selectBestReleaseFromArray(items: unknown[]): Record<string, unknown> | null {
  const candidates = items.filter((item): item is Record<string, unknown> => {
    if (!item || typeof item !== 'object') return false;
    const obj = item as Record<string, unknown>;
    if (obj.draft === true) return false;
    const tag =
      typeof obj.tag_name === 'string'
        ? obj.tag_name
        : typeof obj.version === 'string'
          ? obj.version
          : '';
    return tag.trim().length > 0;
  });

  if (candidates.length === 0) return null;

  const isSemverTag = (obj: Record<string, unknown>): boolean => {
    const raw =
      typeof obj.tag_name === 'string'
        ? obj.tag_name
        : typeof obj.version === 'string'
          ? obj.version
          : '';
    return /^v?\d+\.\d+/i.test(raw.trim());
  };

  const semverCandidates = candidates.filter(isSemverTag);
  if (semverCandidates.length === 0) {
    return candidates[0];
  }

  let best = semverCandidates[0];
  let bestVersion = String(best.tag_name ?? best.version ?? '').trim().replace(/^v/i, '');
  for (let i = 1; i < semverCandidates.length; i++) {
    const cur = semverCandidates[i];
    const curVersion = String(cur.tag_name ?? cur.version ?? '').trim().replace(/^v/i, '');
    if (compareSemver(curVersion, bestVersion) > 0) {
      best = cur;
      bestVersion = curVersion;
    }
  }
  return best;
}

/**
 * Parses a GitHub Releases API response (single release object OR array of releases
 * including pre-releases) or a simple JSON manifest (`{ version, url?, notes? }`).
 */
export function parseUpdateResponse(
  payload: unknown,
  currentVersion: string,
  nowIso = new Date().toISOString(),
): UpdateCheckStatus {
  if (!payload || typeof payload !== 'object') {
    return {
      state: 'error',
      currentVersion,
      message: 'Сервер обновлений вернул некорректный ответ.',
    };
  }

  let obj: Record<string, unknown>;
  if (Array.isArray(payload)) {
    const best = selectBestReleaseFromArray(payload);
    if (!best) {
      return {
        state: 'up-to-date',
        currentVersion,
        latestVersion: currentVersion,
        checkedAt: nowIso,
      };
    }
    obj = best;
  } else {
    obj = payload as Record<string, unknown>;
  }

  const rawVersion =
    typeof obj.tag_name === 'string'
      ? obj.tag_name
      : typeof obj.version === 'string'
        ? obj.version
        : '';
  const latestVersion = rawVersion.trim().replace(/^v/i, '');
  if (!latestVersion) {
    return {
      state: 'error',
      currentVersion,
      message: 'В ответе не найден номер версии.',
    };
  }

  const url =
    extractApkDownloadUrl(obj) ??
    (typeof obj.html_url === 'string'
      ? obj.html_url
      : typeof obj.url === 'string'
        ? obj.url
        : undefined);
  const notes =
    typeof obj.body === 'string'
      ? obj.body.trim().slice(0, 320)
      : typeof obj.notes === 'string'
        ? obj.notes.trim().slice(0, 320)
        : undefined;

  if (compareSemver(latestVersion, currentVersion) > 0) {
    return {
      state: 'available',
      currentVersion,
      latestVersion,
      url,
      notes,
      checkedAt: nowIso,
    };
  }

  return {
    state: 'up-to-date',
    currentVersion,
    latestVersion,
    checkedAt: nowIso,
  };
}

function getReleasesListFallbackUrl(url: string): string | null {
  const match = url.match(/^(https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+)\/releases\/latest\/?$/i);
  return match ? `${match[1]}/releases?per_page=10` : null;
}

export async function checkForAppUpdate(
  currentVersion: string,
  endpointUrl: string,
): Promise<UpdateCheckStatus> {
  const url = endpointUrl.trim();
  if (!url) {
    return {
      state: 'unconfigured',
      currentVersion,
      message: 'Канал обновлений ещё не указан (VITE_UPDATE_CHECK_URL). Текущая сборка готова к локальной работе.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    let res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    // GitHub /releases/latest returns HTTP 404 when only pre-releases exist.
    if (res.status === 404) {
      const fallbackUrl = getReleasesListFallbackUrl(url);
      if (fallbackUrl) {
        res = await fetch(fallbackUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
      }
    }
    if (!res.ok) {
      return {
        state: 'error',
        currentVersion,
        message: `Не удалось проверить обновление (HTTP ${res.status}).`,
      };
    }
    const json = (await res.json()) as unknown;
    return parseUpdateResponse(json, currentVersion);
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return {
      state: 'error',
      currentVersion,
      message: aborted
        ? 'Истекло время ожидания ответа сервера обновлений.'
        : 'Нет подключения к сети или сервер обновлений недоступен.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
