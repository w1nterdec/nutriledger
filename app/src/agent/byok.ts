import type { Db } from '../db/port';
import { checkEndpoint, isPrivateHost } from '../ai/openaiCompat';
import { recordUsage } from './store';
import { consentValid, type AiSettings } from '../ai/config';
import { createKeyStore } from '../ai/keyStore';

export interface Preset {
  id: string;
  label: string;
  endpoint: string;
  model: string;
}

export const PRESETS: Preset[] = [
  { id: 'openrouter', label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini' },
  { id: 'cn', label: '国内兼容端点', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-vl-plus' },
  { id: 'custom', label: '自定义', endpoint: '', model: '' },
];

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  endpoint: string;
  model: string;
  apiKey: string;
  messages: ChatMessage[];
  imageDataUrl?: string;
  timeoutMs?: number;
  /** 只发文本时也要带图（多模态） */
  stream?: boolean;
}

export interface ChatResult {
  ok: boolean;
  content: string;
  promptTokens: number | null;
  completionTokens: number | null;
  degradation: 'json_object' | 'text' | null;
  failure?: 'no_key' | 'offline' | 'timeout' | 'http' | 'parse' | 'bad_image';
}

/** 通道校验：https、无内嵌凭据、拒私网/回环/IPv4 映射 */
export function validateChannel(endpoint: string): { ok: boolean; reason?: string } {
  const basic = checkEndpoint(endpoint);
  if (!basic.ok) return basic;
  if (isPrivateHost(new URL(endpoint).hostname)) return { ok: false, reason: '不接受私网或回环地址' };
  return { ok: true };
}

/** 能力探测：先探 /models，模型列表为空也能用（很多兼容端点不开放列表） */
export async function probe(endpoint: string, apiKey: string, timeoutMs = 8000): Promise<{ ok: boolean; models: string[]; reason?: string }> {
  const check = validateChannel(endpoint);
  if (!check.ok) return { ok: false, models: [], reason: check.reason ?? '端点不合规' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const base = endpoint.endsWith('/chat/completions') ? endpoint.slice(0, -'/chat/completions'.length) : endpoint;
    const response = await fetch(`${base}/models`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return { ok: false, models: [], ...(true ? { reason: `探测失败（HTTP ${response.status}）` } : {}) };
    const body = (await response.json()) as { data?: { id: string }[] };
    return { ok: true, models: (body.data ?? []).map((item) => item.id).slice(0, 50) };
  } catch {
    return { ok: false, models: [], ...({ reason: '探测连不上' } as { reason?: string }) };
  }
}

function buildBody(options: ChatOptions, mode: 'json_object' | 'text') {
  return {
    model: options.model,
    temperature: 0.2,
    ...(mode === 'json_object' ? { response_format: { type: 'json_object' } } : {}),
    messages: [
      { role: 'system', content: options.messages.find((m) => m.role === 'system')?.content ?? '' },
      ...options.messages
        .filter((m) => m.role !== 'system')
        .map((m) =>
          options.imageDataUrl && m.role === 'user'
            ? {
                role: 'user',
                content: [
                  { type: 'text', text: m.content },
                  { type: 'image_url', image_url: { url: options.imageDataUrl } },
                ],
              }
            : { role: m.role, content: m.content },
        ),
    ],
  };
}

/**
 * 三级结构化降级：json_object → 纯文本 → 失败。
 * 任何一级失败都返回失败码，由调用方走手动路径，不编造内容。
 */
export async function chat(options: ChatOptions): Promise<ChatResult> {
  if (!options.apiKey) return { ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null, failure: 'no_key' };
  const check = validateChannel(options.endpoint);
  if (!check.ok) return { ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null, failure: 'http' };

  for (const mode of ['json_object', 'text'] as const) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
    try {
      const response = await fetch(options.endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
        body: JSON.stringify(buildBody(options, mode)),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!response.ok) {
        return {
          ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null,
          failure: response.status === 401 ? 'no_key' : 'http',
        };
      }
      const body = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const content = body.choices?.[0]?.message?.content ?? '';
      if (!content) continue;
      if (mode === 'json_object') {
        try {
          JSON.parse(content);
        } catch {
          continue; // 模型没按结构回，降到纯文本再试
        }
      }
      return {
        ok: true,
        content,
        promptTokens: body.usage?.prompt_tokens ?? null,
        completionTokens: body.usage?.completion_tokens ?? null,
        degradation: mode === 'text' ? 'text' : null,
      };
    } catch (error) {
      clearTimeout(timer);
      const name = (error as Error)?.name;
      const message = String((error as Error)?.message ?? '').toLowerCase();
      if (name === 'AbortError') {
        return { ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null, failure: 'timeout' };
      }
      if (error instanceof TypeError && !message.includes('redirect')) {
        return { ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null, failure: 'offline' };
      }
      return { ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null, failure: 'http' };
    }
  }
  return { ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null, failure: 'parse' };
}

/** 从设置与 KeyStore 组装通道（Key 只在 KeyStore，不落设置表） */
export async function channelFromSettings(settings: AiSettings): Promise<{ endpoint: string; model: string; apiKey: string } | null> {
  if (!consentValid(settings)) return null;
  const key = await createKeyStore().read();
  if (!key) return null;
  return { endpoint: settings.endpoint, model: settings.model, apiKey: key };
}

/**
 * 调用 + 记账：成功/失败/中断都落一行（P1-2）。
 * 无 usage 字段时本地粗估并标记 estimated，不冒充精确。
 */
export async function chatWithLedger(
  db: Db,
  options: ChatOptions & { provider?: string; turnId?: string | null; clientMsgId?: string | null },
): Promise<ChatResult> {
  const result = await chat(options);
  try {
    const rough = Math.ceil((options.messages.reduce((sum, m) => sum + m.content.length, 0) / 3.5));
    await recordUsage(db, {
      id: crypto.randomUUID(),
      provider: options.provider ?? 'custom',
      model: options.model,
      promptTokens: result.promptTokens ?? rough,
      completionTokens: result.completionTokens ?? Math.max(1, Math.round(rough / 4)),
      hasImage: Boolean(options.imageDataUrl),
      turnId: options.turnId ?? null,
      clientMsgId: options.clientMsgId ?? null,
      status: result.ok ? 'ok' : 'failed',
      estimated: result.promptTokens === null,
    });
  } catch {
    // 记账失败不阻断对话（留本地日志由调用方决定）
  }
  return result;
}
