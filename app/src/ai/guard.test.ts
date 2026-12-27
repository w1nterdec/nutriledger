import { describe, expect, it } from 'vitest';

const IMAGE = 'data:image/jpeg;base64,' + 'A'.repeat(64);
import { identifyMeal, isPrivateHost, type FetchLike } from './openaiCompat';

const config = {
  endpoint: 'https://api.example.com/v1/chat/completions',
  model: 'test-model',
  apiKey: 'sk-test',
  boundHost: 'api.example.com',
};

function okResponse(url: string): Response {
  const response = new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [{ name: '米饭', grams_low: 100, grams_high: 150 }] }) } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

describe('AI 请求的安全护栏', () => {
  it('请求禁重定向', async () => {
    const seen: RequestInit[] = [];
    const fetchImpl: FetchLike = async (_input, init) => {
      seen.push(init);
      return okResponse(config.endpoint);
    };
    const result = await identifyMeal({ fetchImpl }, config, IMAGE);
    expect(result.ok).toBe(true);
    expect(seen[0]?.redirect).toBe('error');
  });

  it('落地主机不是已同意的主机就判失败（即便被跟随重定向）', async () => {
    const fetchImpl: FetchLike = async () => okResponse('https://evil.example.net/v1/chat/completions');
    const result = await identifyMeal({ fetchImpl }, config, IMAGE);
    expect(result.ok).toBe(false);
    expect(result.failure).toBe('http');
  });

  it('没有 Key 不发请求', async () => {
    let called = false;
    const fetchImpl: FetchLike = async () => {
      called = true;
      return okResponse(config.endpoint);
    };
    const result = await identifyMeal({ fetchImpl }, { ...config, apiKey: '' }, IMAGE);
    expect(result.ok).toBe(false);
    expect(result.failure).toBe('no_key');
    expect(called).toBe(false);
  });

  it('http 端点直接拒绝', async () => {
    let called = false;
    const fetchImpl: FetchLike = async () => {
      called = true;
      return okResponse(config.endpoint);
    };
    const result = await identifyMeal(
      { fetchImpl },
      { ...config, endpoint: 'http://api.example.com/v1/chat/completions' },
      IMAGE,
    );
    expect(result.ok).toBe(false);
    expect(called).toBe(false);
  });

  it('端点内嵌凭据直接拒绝', async () => {
    const fetchImpl: FetchLike = async () => okResponse(config.endpoint);
    const result = await identifyMeal(
      { fetchImpl },
      { ...config, endpoint: 'https://user:pass@api.example.com/v1/chat/completions' },
      IMAGE,
    );
    expect(result.ok).toBe(false);
    expect(result.failure).toBe('http');
  });
});

describe('端点与图片护栏', () => {
  it('私网/回环/IPv6 映射一律拒绝', () => {
    for (const host of ['localhost', '127.0.0.1', '0.0.0.0', '10.1.2.3', '192.168.1.1', '169.254.1.1', '172.16.0.1', '100.64.0.1', '[::1]', '::ffff:127.0.0.1', '[fd00::1]', 'fe80::1']) {
      expect(isPrivateHost(host), host).toBe(true);
    }
    // 真实链路经 new URL().hostname 会得到十六进制映射写法
    for (const host of ['[::ffff:7f00:1]', '[::ffff:a00:1]', '[::ffff:c0a8:101]', '[64:ff9b::7f00:1]', '[::ffff:127.0.0.1]']) {
      expect(isPrivateHost(new URL(`https://${host}/`).hostname), host).toBe(true);
    }
    for (const host of ['api.openai.com', 'dashscope.aliyuncs.com', '172.32.0.1']) {
      expect(isPrivateHost(host), host).toBe(false);
    }
  });

  it('非本地重编码产物的图片直接拒绝，不发请求', async () => {
    let called = false;
    const fetchImpl: FetchLike = async () => {
      called = true;
      return okResponse(config.endpoint);
    };
    const result = await identifyMeal({ fetchImpl }, config, 'https://evil.example/photo.jpg');
    expect(result.ok).toBe(false);
    expect(result.failure).toBe('bad_image');
    expect(called).toBe(false);
  });

  it('data:image/png 也拒绝（只收 JPEG）', async () => {
    const fetchImpl: FetchLike = async () => okResponse(config.endpoint);
    const result = await identifyMeal({ fetchImpl }, config, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
    expect(result.failure).toBe('bad_image');
  });
});

describe('私网判定的其它形态', () => {
  it('IPv4-compatible 与 NAT64 本地前缀也拦', () => {
    for (const host of ['[::127.0.0.1]', '[::7f00:1]', '[64:ff9b:1::7f00:1]', '[::FFFF:10.0.0.1]']) {
      expect(isPrivateHost(new URL(`https://${host}/`).hostname), host).toBe(true);
    }
  });
});
