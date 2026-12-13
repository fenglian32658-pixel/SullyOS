// 兔子机新增功能的本机数据备份：这些数据存在 localStorage，不在 IndexedDB 主库里，
// 导出备份时单独打包，导入时写回。只认白名单键，坏数据跳过，绝不污染其它键。
export const TUZI_LOCAL_KEYS = [
  'tuzi:story-meet:v1',
  'tuzi:novel-comments:v1',
  'tuzi:novel-author:v1',
  'tuzi:wallet:v1',
  'tuzi:concise-chat-mode:v1',
  'tuzi:concise-chat-mode-char:v1',
  'tuzi:novel-progress:v1',
  'tuzi:chat-link:v1',
  'tuzi:affection-tone:v1',
  'tuzi:novel-tip:v1',
] as const;

export interface TuziLocalBackup {
  version: 1;
  entries: Record<string, string>;
}

const MAX_ENTRY_LEN = 16 * 1024 * 1024;

export function exportTuziLocalBackup(): TuziLocalBackup | undefined {
  const entries: Record<string, string> = {};
  for (const key of TUZI_LOCAL_KEYS) {
    try {
      const value = localStorage.getItem(key);
      if (value !== null && value.length <= MAX_ENTRY_LEN) entries[key] = value;
    } catch { /* 本机存储不可用时跳过 */ }
  }
  return Object.keys(entries).length > 0 ? { version: 1, entries } : undefined;
}

export function importTuziLocalBackup(data: unknown): void {
  if (!data || typeof data !== 'object') return;
  const entries = (data as TuziLocalBackup).entries;
  if (!entries || typeof entries !== 'object') return;
  for (const key of TUZI_LOCAL_KEYS) {
    const value = entries[key];
    if (typeof value !== 'string' || value.length > MAX_ENTRY_LEN) continue;
    // 简洁模式开关是 '1' 标记，其余应为 JSON，坏了就跳过不写
    if (key !== 'tuzi:concise-chat-mode:v1' && key !== 'tuzi:affection-tone:v1' && key !== 'tuzi:novel-tip:v1') {
      try { JSON.parse(value); } catch { continue; }
    }
    try { localStorage.setItem(key, value); } catch { /* 写不进就跳过，不白屏 */ }
  }
}
