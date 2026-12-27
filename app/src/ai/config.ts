import { checkEndpoint } from './openaiCompat';
import type { Db } from '../db/port';

export interface AiSettings {
  provider: string;
  endpoint: string;
  model: string;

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

/** 端点安全校验：与请求路径同一套（https、无内嵌凭据、非私网/回环/IPv4 映射） */
export function validateEndpoint(endpoint: string): { ok: boolean; reason?: string } {
  return checkEndpoint(endpoint);
}

export function consentValid(settings: AiSettings): boolean {
  if (!settings.endpoint || !settings.model) return false;
  try {
    const host = new URL(settings.endpoint).host;
    return settings.consentedHost === host && settings.consentedModel === settings.model;
  } catch {
    return false;
  }
}
