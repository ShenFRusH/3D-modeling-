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

/**
 * Parses either a GitHub Releases API response or a simple JSON manifest
 * (`{ version, url?, notes? }`).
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

  const obj = payload as Record<string, unknown>;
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
    typeof obj.html_url === 'string'
      ? obj.html_url
      : typeof obj.url === 'string'
        ? obj.url
        : undefined;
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
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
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
