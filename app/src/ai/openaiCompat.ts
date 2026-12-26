import { parseAiResult, SYSTEM_PROMPT, type AiCallResult, type AiFailure } from './contract';

/**
 * OpenAI 兼容适配器（三档预设：OpenRouter / 国内兼容端点 / 自定义）。
 * 约束：强制 https、拒绝内嵌凭据、超时 12 秒可取消、任何失败都返回失败码由界面降级到手动。
 */

export interface AiConfig {
  endpoint: string;
  model: string;
  apiKey: string;
  /** 与端点绑定的主机名，换主机必须重新确认 */
  boundHost?: string;
  timeoutMs?: number;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function checkEndpoint(endpoint: string): { ok: boolean; reason?: string } {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, reason: '端点不是合法 URL' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: '只允许 https 端点' };
  if (url.username || url.password) return { ok: false, reason: '端点里不能内嵌账号密码' };
  return { ok: true };
}

export const DEFAULT_TIMEOUT_MS = 12_000;

export async function identifyMeal(
  deps: { fetchImpl: FetchLike },
  config: AiConfig,
  imageDataUrl: string,
): Promise<AiCallResult> {
  if (!config.apiKey) return { ok: false, items: [], dropped: [], failure: 'no_key' };

  const endpointCheck = checkEndpoint(config.endpoint);
  if (!endpointCheck.ok) return { ok: false, items: [], dropped: [], failure: 'http' };

  if (config.boundHost) {
    const host = new URL(config.endpoint).host;
    if (host !== config.boundHost) {
      return { ok: false, items: [], dropped: [], failure: 'http' };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await deps.fetchImpl(config.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: '识别这张餐盘里的菜品和各自克数区间。' },
              { type: 'image_url', image_url: { url: imageDataUrl } },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      return { ok: false, items: [], dropped: [], failure: response.status === 401 ? 'no_key' : 'http' };
    }

    const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const content = body.choices?.[0]?.message?.content;
    if (!content) return { ok: false, items: [], dropped: [], failure: 'parse' };

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(content);
    } catch {
      return { ok: false, items: [], dropped: [], failure: 'parse' };
    }

    const parsed = parseAiResult(parsedJson);
    if (parsed.items.length === 0) {
      return { ok: false, items: [], dropped: parsed.dropped, failure: 'parse' };
    }
    return { ok: true, items: parsed.items, dropped: parsed.dropped };
  } catch (error) {
    const failure: AiFailure = (error as Error)?.name === 'AbortError' ? 'timeout' : 'offline';
    return { ok: false, items: [], dropped: [], failure };
  } finally {
    clearTimeout(timer);
  }
}

export const FAILURE_TEXT: Record<AiFailure, string> = {
  no_key: '没有配置可用的 Key，走手动记餐。',
  offline: '网络不通，走手动记餐。',
  timeout: '识别超时（12 秒），走手动记餐。',
  http: '识别服务返回异常，走手动记餐。',
  parse: '返回内容无法解析，走手动记餐。',
};

/** 三档预设：都走 OpenAI 兼容 chat/completions，只是端点/模型不同 */
export const PRESETS: { id: string; label: string; endpoint: string; model: string }[] = [
  { id: 'openrouter', label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini' },
  { id: 'cn', label: '国内兼容端点', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-vl-plus' },
  { id: 'custom', label: '自定义', endpoint: '', model: '' },
];
