import { exportStateJSON, importStateJSON } from './storage.js';

export const GIST_CONFIG_KEY = 'cognitive_os_gist_config_v1';
const GIST_FILENAME = 'cognitive-os-sync.json';
const GIST_API_BASE = 'https://api.github.com/gists';

function getStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadGistConfig() {
  const empty = { token: '', gistId: '', lastSyncedAt: '' };
  const storage = getStorage();
  if (!storage) return empty;

  try {
    const raw = storage.getItem(GIST_CONFIG_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty;
    return {
      token: typeof parsed.token === 'string' ? parsed.token : '',
      gistId: typeof parsed.gistId === 'string' ? parsed.gistId : '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : '',
    };
  } catch {
    return empty;
  }
}

export function saveGistConfig({ token = '', gistId = '', lastSyncedAt = '' } = {}) {
  const config = {
    token: String(token ?? '').trim(),
    gistId: String(gistId ?? '').trim(),
    lastSyncedAt: String(lastSyncedAt ?? '').trim(),
  };
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(GIST_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Ignore quota or privacy-mode storage errors
    }
  }
  return config;
}

export function clearGistConfig() {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(GIST_CONFIG_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

function formatHttpError(action, status) {
  if (status === 401) {
    return 'GitHub Token 无效或已过期，请重新检查后重试。';
  }
  if (status === 403) {
    return 'Token 缺少 gist 权限或触发 API 频率限制，请检查权限后重试。';
  }
  if (status === 404) {
    return action === 'push'
      ? '未找到该 Gist ID（或当前 Token 无权修改），可清空 Gist ID 首次自动创建。'
      : '未找到该 Gist ID（或当前 Token 无权访问），请确认 ID 是否正确。';
  }
  return `${action === 'push' ? '上传' : '拉取'}失败（HTTP ${status}），请稍后重试。`;
}

export async function pushStateToGist({ token, gistId } = {}) {
  const cleanToken = String(token ?? '').trim();
  const cleanGistId = String(gistId ?? '').trim();

  if (!cleanToken) {
    return { ok: false, message: '请先填写具有 gist 权限的 GitHub Token。' };
  }

  // exportStateJSON() reads only STORAGE_KEY (cognitive_os_v1); Gist token is never included
  const content = exportStateJSON();
  const isUpdate = Boolean(cleanGistId);
  const url = isUpdate
    ? `${GIST_API_BASE}/${encodeURIComponent(cleanGistId)}`
    : GIST_API_BASE;

  let response;
  try {
    response = await fetch(url, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        description: 'Cognitive OS Private Sync Backup',
        public: false,
        files: {
          [GIST_FILENAME]: { content },
        },
      }),
    });
  } catch {
    return { ok: false, message: '网络请求失败，请检查网络连接后重试。' };
  }

  if (!response.ok) {
    return { ok: false, message: formatHttpError('push', response.status) };
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return { ok: false, message: '云端返回的数据格式异常，请稍后重试。' };
  }

  const resolvedId = typeof data?.id === 'string' && data.id ? data.id : cleanGistId;
  if (!resolvedId) {
    return { ok: false, message: '云端未返回有效的 Gist ID，请稍后重试。' };
  }

  const lastSyncedAt = new Date().toISOString();
  saveGistConfig({ token: cleanToken, gistId: resolvedId, lastSyncedAt });

  return {
    ok: true,
    gistId: resolvedId,
    lastSyncedAt,
    message: isUpdate ? '已同步更新至私有 Gist。' : '已创建私有 Gist 并完成首次备份。',
  };
}

export async function pullStateFromGist({ token, gistId } = {}) {
  const cleanToken = String(token ?? '').trim();
  const cleanGistId = String(gistId ?? '').trim();

  if (!cleanToken) {
    return { ok: false, message: '请先填写具有 gist 权限的 GitHub Token。' };
  }
  if (!cleanGistId) {
    return { ok: false, message: '请填写要拉取的私有 Gist ID。' };
  }

  let response;
  try {
    response = await fetch(`${GIST_API_BASE}/${encodeURIComponent(cleanGistId)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cleanToken}`,
      },
    });
  } catch {
    return { ok: false, message: '网络请求失败，请检查网络连接后重试。' };
  }

  if (!response.ok) {
    return { ok: false, message: formatHttpError('pull', response.status) };
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return { ok: false, message: '云端返回的数据格式异常，请稍后重试。' };
  }

  const file = data?.files?.[GIST_FILENAME];
  if (!file) {
    return {
      ok: false,
      message: `该 Gist 中未找到 ${GIST_FILENAME} 备份文件。`,
    };
  }

  let content = typeof file.content === 'string' ? file.content : '';
  if ((file.truncated || !content) && typeof file.raw_url === 'string' && file.raw_url) {
    try {
      const rawRes = await fetch(file.raw_url);
      if (!rawRes.ok) {
        return { ok: false, message: '备份文件较大，读取完整内容失败，请稍后重试。' };
      }
      content = await rawRes.text();
    } catch {
      return { ok: false, message: '读取完整云端备份失败，请检查网络后重试。' };
    }
  }

  const importResult = importStateJSON(content);
  if (!importResult.ok) {
    return { ok: false, message: importResult.message };
  }

  const lastSyncedAt = new Date().toISOString();
  saveGistConfig({ token: cleanToken, gistId: cleanGistId, lastSyncedAt });

  return {
    ok: true,
    gistId: cleanGistId,
    lastSyncedAt,
    message: '已从私有 Gist 拉取并更新本地记录。',
  };
}
