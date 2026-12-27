import { checkEndpoint } from './openaiCompat';
import type { Db } from '../db/port';

/** 端点/模型/同意 非敏感配置存 settings 表；Key 只进 KeyStore */
export interface AiSettings {
  provider: string;
  endpoint: string;
  model: string;
  /** 用户已同意的 host（换 host 必须重新同意） */
  consentedHost: string | null;
  consentedModel: string | null;
}

export const DEFAULT_SETTINGS: AiSettings = {
  provider: 'custom',
  endpoint: '',
  model: '',
  consentedHost: null,
  consentedModel: null,
};

const PREFIX = 'ai.';

export async function loadAiSettings(db: Db): Promise<AiSettings> {
  const rows = await db.all<{ key: string; value: string }>(
    "SELECT key, value FROM settings WHERE key LIKE 'ai.%'",
  );
  const out: AiSettings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    const field = row.key.slice(PREFIX.length) as keyof AiSettings;
    if (field in out) {
      (out as unknown as Record<string, string | null>)[field] = row.value === '' ? null : row.value;
    }
  }
  return out;
}

export async function saveAiSettings(db: Db, next: AiSettings): Promise<void> {
  const ts = new Date().toISOString();
  for (const [field, value] of Object.entries(next)) {
    await db.run(
      'INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)',
      [`${PREFIX}${field}`, value === null ? '' : String(value), ts],
    );
  }
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i;

/** 端点安全校验：https、无内嵌凭据、非私网/回环 */
export function validateEndpoint(endpoint: string): { ok: boolean; reason?: string } {
  const basic = checkEndpoint(endpoint);
  if (!basic.ok) return basic;
  const host = new URL(endpoint).hostname;
  if (PRIVATE_HOST.test(host)) return { ok: false, reason: '不接受私网或回环地址' };
  return { ok: true };
}

/** 同意是否覆盖当前 host + model */
export function consentValid(settings: AiSettings): boolean {
  if (!settings.endpoint || !settings.model) return false;
  const host = new URL(settings.endpoint).host;
  return settings.consentedHost === host && settings.consentedModel === settings.model;
}
