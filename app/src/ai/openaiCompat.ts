import { parseAiResult, SYSTEM_PROMPT, type AiCallResult, type AiFailure } from './contract';
import { isReencodedJpeg } from './exif';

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
  if (isPrivateHost(url.hostname)) return { ok: false, reason: '不接受私网或回环地址' };
  return { ok: true };
}

/** IPv4 映射地址（::ffff:127.0.0.1、::ffff:7f00:1、::127.0.0.1、::7f00:1）转点分十进制 */
function mappedIpv4(bare: string): string | null {
  const dotted = bare.match(/^(?:::|(?:0:)+)(?:ffff:)?([0-9a-f:.]+)$/i);
  const nat64 = bare.match(/^(?:64:ff9b(?::1)?)::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (dotted) {
    const rest = dotted[1] ?? '';
    if (rest.includes('.')) return rest;
    const parts = rest.split(':');
    if (parts.length !== 2) return null;
    const hi = Number.parseInt(parts[0] ?? '', 16);
    const lo = Number.parseInt(parts[1] ?? '', 16);
    if (!Number.isFinite(hi) || !Number.isFinite(lo)) return null;
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  if (nat64) {
    const hi = Number.parseInt(nat64[1] ?? '', 16);
    const lo = Number.parseInt(nat64[2] ?? '', 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

/** 私网/回环判定：含 IPv4 缩写、IPv6、IPv4 映射（含十六进制写法）与 NAT64 */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  const bare = host.replace(/^\[|\]$/g, '');
  if (
    bare.startsWith('::ffff:') ||
    /^(?:0:){1,5}ffff:/.test(bare) ||
    /^64:ff9b(?::1)?::/.test(bare) ||
    /^(?:::|(?:0:){1,5})(?:ffff:)?[0-9a-f:.]+$/.test(bare)
  ) {
    const mapped = mappedIpv4(bare);
    if (mapped) return isPrivateHost(mapped);
  }
  if (host === '0.0.0.0' || host === '::' || host === '[::]' || host === '::1' || host === '[::1]') return true;
  if (/^(0|127|10|169\.254|192\.168)\./.test(bare)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(bare)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(bare)) return true;
  if (/^(fc|fd)[0-9a-f]{2}:/.test(bare) || bare.startsWith('fe80') || bare.startsWith('ff')) return true;
  return false;
}

export const DEFAULT_TIMEOUT_MS = 12_000;

export async function identifyMeal(
  deps: { fetchImpl: FetchLike },
  config: AiConfig,
  imageDataUrl: string,
): Promise<AiCallResult> {
  if (!config.apiKey) return { ok: false, items: [], dropped: [], failure: 'no_key' };
  // 只接受本地重编码后的 JPEG：任何别的来源（原图/外链）一律拒绝上传
  if (!isReencodedJpeg(imageDataUrl)) return { ok: false, items: [], dropped: [], failure: 'bad_image' };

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
      redirect: 'error',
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

    // 重定向一律不跟；即便被跟随，落地主机也必须等于已同意的主机
    let landed = '';
    try {
      landed = response.url ? new URL(response.url).host : new URL(config.endpoint).host;
    } catch {
      return { ok: false, items: [], dropped: [], failure: 'http' };
    }
    if (config.boundHost && landed !== config.boundHost) {
      return { ok: false, items: [], dropped: [], failure: 'http' };
    }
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
    const name = (error as Error)?.name;
    const message = String((error as Error)?.message ?? '').toLowerCase();
    let failure: AiFailure = 'http';
    if (name === 'AbortError') failure = 'timeout';
    else if (error instanceof TypeError && !message.includes('redirect')) failure = 'offline';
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
  bad_image: '图片不是本地重编码产物，拒绝上传，走手动记餐。',
};

/** 三档预设：都走 OpenAI 兼容 chat/completions，只是端点/模型不同 */
export const PRESETS: { id: string; label: string; endpoint: string; model: string }[] = [
  { id: 'openrouter', label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini' },
  { id: 'cn', label: '国内兼容端点', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-vl-plus' },
  { id: 'custom', label: '自定义', endpoint: '', model: '' },
];
