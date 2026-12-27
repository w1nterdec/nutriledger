import { describe, expect, it } from 'vitest';

const IMAGE = 'data:image/jpeg;base64,' + 'A'.repeat(64);
import { parseAiResult, pickGrams, stripNutritionFromName } from './contract';
import { checkEndpoint, identifyMeal, type FetchLike } from './openaiCompat';

describe('AI 契约', () => {
  it('夹带营养数字：丢弃这些字段，条目保留、流程继续', () => {
    const parsed = parseAiResult({
      items: [
        {
          name: '番茄炒蛋',
          grams_low: 150,
          grams_high: 220,
          confidence: 'medium',
          kcal: 320,
          protein: 12,
          fat_g: 20,
          sodium_mg: 800,
        },
      ],
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.dropped.sort()).toEqual(['fat_g', 'kcal', 'protein', 'sodium_mg'].sort());
    expect(parsed.items[0]?.gramsLow).toBe(150);
    expect(parsed.items[0]?.gramsHigh).toBe(220);
  });

  it('置信只出三档：模型自报百分比被归并、不展示原始值', () => {
    const parsed = parseAiResult({
      items: [
        { name: 'A', grams_range: [100, 120], confidence: '92%' },
        { name: 'B', grams_range: [100, 120], confidence: 0.3 },
        { name: 'C', grams_range: [100, 120] },
      ],
    });
    expect(parsed.items.map((i) => i.confidence)).toEqual(['high', 'low', 'medium']);
  });

  it('缺名或克数的条目被跳过并只回原因码，不编造', () => {
    const parsed = parseAiResult({
      items: [{ grams_low: 10, grams_high: 20 }, { name: '米饭', grams_low: 100, grams_high: 180 }],
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.skipped).toEqual(['missing_name']);
  });

  it('未知单位不当克：整条跳过并回原因码', () => {
    const parsed = parseAiResult({
      items: [
        { name: '米饭', grams_low: 100, grams_high: 150, unit: '碗' },
        { name: '牛奶', grams_low: 200, grams_high: 250, unit: 'ml' },
      ],
    });
    expect(parsed.skipped).toEqual(['unit_unknown']);
    expect(parsed.items[0]?.name).toBe('牛奶');
  });

  it('克数区间异常（倒挂/超上限）拒绝', () => {
    const parsed = parseAiResult({
      items: [
        { name: 'A', grams_range: [300, 100] },
        { name: 'B', grams_range: [100, 5000] },
        { name: 'C', grams_range: [50, 80] },
      ],
    });
    expect(parsed.items.map((i) => i.name)).toEqual(['C']);
    expect(parsed.skipped).toEqual(['bad_range', 'range_out_of_bounds']);
  });

  it('菜名夹带营养被剥离，不影响匹配', () => {
    expect(stripNutritionFromName('番茄炒蛋（320 kcal 蛋白质 12g）')).toBe('番茄炒蛋');
    expect(stripNutritionFromName('米饭 200kcal')).toBe('米饭');
  });

  it('默认克数取区间中位偏上', () => {
    expect(pickGrams(100, 200)).toBe(160);
    expect(pickGrams(0, 100)).toBe(60);
    expect(pickGrams(-10, 50)).toBe(30);
  });
});

describe('端点与调用约束', () => {
  it('只允许 https、不允许内嵌凭据', () => {
    expect(checkEndpoint('https://api.example.com/v1/chat').ok).toBe(true);
    expect(checkEndpoint('http://api.example.com/v1/chat').ok).toBe(false);
    expect(checkEndpoint('https://user:pw@api.example.com/v1').ok).toBe(false);
  });

  it('没有 Key 时不发请求', async () => {
    let called = 0;
    const fetchImpl: FetchLike = async () => {
      called += 1;
      return new Response('{}');
    };
    const result = await identifyMeal({ fetchImpl }, { endpoint: 'https://x.example/v1', model: 'm', apiKey: '' }, IMAGE);
    expect(result.failure).toBe('no_key');
    expect(called).toBe(0);
  });

  it('成功返回时丢弃营养字段、克数区间可确认', async () => {
    const fetchImpl: FetchLike = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [{ name: '米饭', grams_low: 100, grams_high: 180, kcal: 200, protein: 5 }],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      );

    const result = await identifyMeal(
      { fetchImpl },
      { endpoint: 'https://api.example.com/v1/chat/completions', model: 'm', apiKey: 'k' },
      IMAGE,
    );
    expect(result.ok).toBe(true);
    expect(result.items[0]?.name).toBe('米饭');
    expect(result.dropped.sort()).toEqual(['kcal', 'protein'].sort());
  });

  it('401 / 超时 / 返回不可解析都降级，不抛异常', async () => {
    const unauthorized: FetchLike = async () => new Response('{}', { status: 401 });
    const r1 = await identifyMeal({ fetchImpl: unauthorized }, { endpoint: 'https://a.example/v', model: 'm', apiKey: 'k' }, IMAGE);
    expect(r1.failure).toBe('no_key');

    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    const r2 = await identifyMeal(
      { fetchImpl: hanging },
      { endpoint: 'https://a.example/v', model: 'm', apiKey: 'k', timeoutMs: 20 },
      IMAGE,
    );
    expect(r2.failure).toBe('timeout');

    const garbage: FetchLike = async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'not json' } }] }), { status: 200 });
    const r3 = await identifyMeal({ fetchImpl: garbage }, { endpoint: 'https://a.example/v', model: 'm', apiKey: 'k' }, IMAGE);
    expect(r3.failure).toBe('parse');
  });

  it('换端点主机必须重新确认（绑定主机不符即拒绝）', async () => {
    let called = 0;
    const fetchImpl: FetchLike = async () => {
      called += 1;
      return new Response('{}');
    };
    const result = await identifyMeal(
      { fetchImpl },
      { endpoint: 'https://other.example/v1', model: 'm', apiKey: 'k', boundHost: 'api.example.com' },
      IMAGE,
    );
    expect(result.failure).toBe('http');
    expect(called).toBe(0);
  });
});

describe('单位与字段口径', () => {
  it('kg 声明对点值与区间同时生效', () => {
    const parsed = parseAiResult({
      items: [{ name: '米饭', grams: 0.2, grams_low: 0.15, grams_high: 0.25, unit: 'kg' }],
    });
    expect(parsed.items[0]?.gramsLow).toBe(150);
    expect(parsed.items[0]?.gramsHigh).toBe(250);
    expect(parsed.items[0]?.grams).toBe(210); // 取区间 60% 处
  });

  it('能量/千焦也算模型给的营养，进丢弃清单', () => {
    const parsed = parseAiResult({
      items: [{ name: '米饭', grams_low: 100, grams_high: 150, energy: 500, 千焦: 2000 }],
    });
    expect(parsed.dropped).toContain('energy');
    expect(parsed.dropped).toContain('千焦');
    expect(parsed.items[0]?.gramsLow).toBe(100);
  });
});

describe('kg 与 range 别名', () => {
  it('unit=kg 且给 range 数组时按千克换算', () => {
    const parsed = parseAiResult({
      items: [{ name: '牛奶', range: [0.15, 0.25], unit: 'kg' }],
    });
    expect(parsed.items[0]?.gramsLow).toBe(150);
    expect(parsed.items[0]?.gramsHigh).toBe(250);
  });
});
