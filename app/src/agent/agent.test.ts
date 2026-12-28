import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood, getFood, installSeed } from '../db/repo';
import { executeTool, type ToolRequest } from './executor';
import { toolNames } from './tools';
import { decideMeal, inferMealType, nutritionDate } from './mealTime';
import { synthConfidence } from './confidence';
import { CATEGORY_LABEL, coverageOfItems } from './categories';
import { processOutbox, retryOutbox } from './outbox';
import { libraryRows, sourceLabel } from './store';
import { analyzeDay, proposePlan, weekCoverage } from './findings';
import { buildContext, coverageCard, ingest, preRoute, startTurn, transition } from './runtime';
import { chat, validateChannel, PRESETS, channelFromSettings } from './byok';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

const req = (over: Partial<ToolRequest>): ToolRequest => ({
  turnId: 'turn-1',
  callIndex: 0,
  tool: 'log',
  args: { items: [{ name: '米饭', grams_low: 100, grams_high: 150, categories: ['grain_potato'] }] },
  conversationId: 'conv-1',
  messageId: 'msg-1',
  ...over,
});

describe('S1 数据层 v3', () => {
  it('迁移后 v3 新表都在', async () => {
    const db = await fresh();
    const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    for (const name of ['conversations', 'messages', 'tool_calls', 'meal_records', 'meal_items', 'memory_facts', 'meal_plans', 'outbox', 'audit_log']) {
      expect(tables.some((t) => t.name === name), name).toBe(true);
    }
    await db.close();
  });

  it('工具清单就是那 9 个', () => {
    expect(toolNames()).toEqual(['log', 'correct', 'delete', 'query_analysis', 'plan', 'adjust', 'remember', 'set_goal', 'forget']);
  });
});

describe('S2 执行器', () => {
  it('log 落库：餐次研判 + 品类标签 + 本地取值', async () => {
    const db = await fresh();
    const foodId = await createCustomFood(db, {
      name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3,
      carb_100: 28, fiber_100: null, sodium_100: null,
    });
    const food = await getFood(db, foodId);
    expect(food).not.toBeNull();

    const receipt = await executeTool(db, req({ args: { items: [{ name: '米饭', grams_low: 100, grams_high: 150, categories: ['grain_potato', 'other'] }], note: '中午吃米饭' } }));
    expect(receipt.ok).toBe(true);
    expect(receipt.needsConfirm).toBe(true); // record_then_ask
    expect(receipt.summary).toContain('午餐');

    const records = await db.all('SELECT * FROM meal_records');
    expect(records).toHaveLength(1);
    const items = await db.all('SELECT * FROM meal_items');
    expect(items).toHaveLength(1);
    expect(items[0]?.categories).toBe('["grain_potato","other"]');
    expect(items[0]?.kcal_100).toBe(130);
    await db.close();
  });

  it('幂等：同一 turn+call 只执行一次，重复调用复用回执', async () => {
    const db = await fresh();
    const first = await executeTool(db, req({ args: { items: [{ name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] }] } }));
    const second = await executeTool(db, req({ args: { items: [{ name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] }] } }));
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(second.code).toBe('duplicate');
    expect(await db.all('SELECT * FROM meal_records')).toHaveLength(1);
    await db.close();
  });

  it('契约不合法直接拒绝', async () => {
    const db = await fresh();
    const receipt = await executeTool(db, req({ args: { items: [{ name: '', grams_low: 0, grams_high: 99999, categories: ['nope'] }] } }));
    expect(receipt.status).toBe('rejected');
    expect(receipt.code).toBe('schema');
    await db.close();
  });

  it('delete 必须确认；确认后软删且可审计撤销', async () => {
    const db = await fresh();
    const logged = await executeTool(db, req({}));
    const recordId = (logged.payload as { recordId: string }).recordId;

    const denied = await executeTool(db, req({ tool: 'delete', args: { record_id: recordId }, callIndex: 1 }));
    expect(denied.status).toBe('rejected');
    expect(denied.needsConfirm).toBe(true);

    const done = await executeTool(db, req({ tool: 'delete', args: { record_id: recordId }, callIndex: 2, confirm: true }));
    expect(done.ok).toBe(true);
    expect(await db.all('SELECT * FROM meal_records WHERE deleted_at IS NULL')).toHaveLength(0);

    const audit = await db.all<{ id: string; action: string }>('SELECT id, action FROM audit_log');
    expect(audit.some((a) => a.action === 'delete')).toBe(true);
    await db.close();
  });

  it('remember/forget 走记忆表，forget 必须确认', async () => {
    const db = await fresh();
    const remembered = await executeTool(db, req({ tool: 'remember', args: { kind: 'allergy', subject: '花生', predicate: '忌口', value: '不吃花生' }, callIndex: 1 }));
    expect(remembered.ok).toBe(true);
    const facts = await db.all<{ id: string }>('SELECT * FROM memory_facts WHERE revoked_at IS NULL');
    if (!facts[0]) throw new Error('记忆没写进去');
    expect(facts).toHaveLength(1);

    const denied = await executeTool(db, req({ tool: 'forget', args: { fact_id: facts[0]!.id }, callIndex: 2 }));
    expect(denied.status).toBe('rejected');
    const done = await executeTool(db, req({ tool: 'forget', args: { fact_id: facts[0]!.id }, callIndex: 3, confirm: true }));
    expect(done.ok).toBe(true);
    expect(await db.all('SELECT * FROM memory_facts WHERE revoked_at IS NULL')).toHaveLength(0);
    await db.close();
  });

  it('query_analysis 只读，返回品类覆盖', async () => {
    const db = await fresh();
    await executeTool(db, req({ args: { items: [{ name: '菠菜', grams_low: 150, grams_high: 200, categories: ['vegetable'] }] } }));
    const receipt = await executeTool(db, req({ tool: 'query_analysis', args: {}, callIndex: 1 }));
    expect(receipt.ok).toBe(true);
    const payload = receipt.payload as { coverage: { covered: number; total: number; missing: string[]; coveredList: string[] } };
    expect(payload.coverage.total).toBe(10);
    expect(payload.coverage.covered).toBe(1);
    expect(payload.coverage.missing).toHaveLength(9);
    await db.close();
  });

  it('plan 先问后记，accept 才落库', async () => {
    const db = await fresh();
    const date = new Date().toISOString().slice(0, 10);
    const proposed = await executeTool(db, req({ tool: 'plan', args: { date }, callIndex: 2 }));
    expect(proposed.ok).toBe(true);
    expect(proposed.needsConfirm).toBe(true);
    expect(await db.all('SELECT * FROM meal_plans')).toHaveLength(0);

    const accepted = await executeTool(db, req({ tool: 'plan', args: { date, accept: true }, callIndex: 3, confirm: true }));
    expect(accepted.ok).toBe(true);
    expect(await db.all('SELECT * FROM meal_plans')).toHaveLength(1);
    await db.close();
  });

  it('adjust 克数改动写审计', async () => {
    const db = await fresh();
    await executeTool(db, req({ args: { items: [{ name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] }] } }));
    const item = (await db.all('SELECT * FROM meal_items'))[0]!;
    const receipt = await executeTool(db, req({ tool: 'adjust', args: { item_id: item.id, grams: 80 }, callIndex: 1 }));
    expect(receipt.ok).toBe(true);
    const after = (await db.all('SELECT * FROM meal_items'))[0]!;
    expect(after.grams).toBe(80);
    expect(await db.all('SELECT * FROM audit_log WHERE action = \'adjust\'')).toHaveLength(1);
    await db.close();
  });
});

describe('餐次与置信', () => {
  it('语义优先于时间窗；显式最优先', () => {
    expect(inferMealType('中午吃面条', new Date('2026-12-27T22:00:00')).meal).toBe('lunch');
    expect(decideMeal('随便吃点', 'breakfast').basis).toBe('explicit');
    expect(decideMeal('随便吃点', 'breakfast').mealType).toBe('breakfast');
  });

  it('04:00 前算前一天（夜宵归前日）', () => {
    const late = nutritionDate(new Date('2026-12-27T02:30:00'));
    expect(late.date).toBe('2026-12-26');
    expect(late.previousDay).toBe(true);
    const morning = nutritionDate(new Date('2026-12-27T08:00:00'));
    expect(morning.date).toBe('2026-12-27');
  });

  it('置信只出高/中/低', () => {
    expect(synthConfidence({ match: 'exact', ratio: 0.3, categoryKnown: true })).toBe('high');
    expect(synthConfidence({ declared: 'low', match: 'exact', ratio: 0.1 })).toBe('low');
    expect(synthConfidence({ match: 'none' })).toBe('low');
    expect(['high', 'medium', 'low']).toContain(synthConfidence({ match: 'alias', ratio: 0.9 }));
  });

  it('品类覆盖统计去重', () => {
    const coverage = coverageOfItems('2026-12-27', [
      { categories: '["grain_potato","vegetable"]' },
      { categories: '["grain_potato"]' },
      { categories: '[]' },
      { categories: 'not-json' },
    ]);
    expect(coverage.covered).toBe(2);
  });
});

describe('S3 运行时', () => {
  it('先落原文：断网也入库并进 outbox', async () => {
    const db = await fresh();
    const result = await ingest(db, {
      conversationId: 'c1', clientMsgId: 'm1', role: 'user', kind: 'text', text: '中午吃了米饭', online: false,
    });
    expect(result.queued).toBe(true);
    expect(await db.all('SELECT * FROM messages')).toHaveLength(1);
    expect(await db.all('SELECT * FROM outbox')).toHaveLength(1);
    await db.close();
  });

  it('预路由：断网排队、无内容不过模型', () => {
    expect(preRoute({ online: false, hasPhoto: false, text: 'x' })).toBe('queued');
    expect(preRoute({ online: true, hasPhoto: false, text: '' })).toBe('local_only');
    expect(preRoute({ online: true, hasPhoto: false, text: '记餐' })).toBe('model');
  });

  it('状态机拒绝越级跳转', () => {
    const turn = startTurn('c1', 'm1');
    expect(() => transition(turn, 'idle')).toThrow();
    expect(() => transition(turn, 'needs_confirm')).toThrow();
    expect(transition(turn, 'tool_pending').state).toBe('tool_pending');
    expect(transition(turn, 'done').state).toBe('done');
  });

  it('上下文带品类覆盖，卡片以品类为主', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'c1', clientMsgId: 'm1', role: 'user', kind: 'text', text: '中午吃米饭' });
    await executeTool(db, req({ conversationId: 'c1', messageId: 'm1', args: { items: [{ name: '米饭', grams_low: 100, grams_high: 150, categories: ['grain_potato'] }] } }));
    const context = await buildContext(db, 'c1', new Date().toISOString().slice(0, 10));
    expect(context.coverage.total).toBe(10);
    const card = coverageCard(coverageOfItems(new Date().toISOString().slice(0, 10), [{ categories: '["grain_potato"]' }]), CATEGORY_LABEL);
    expect(card.kind).toBe('coverage');
    await db.close();
  });
});

describe('S4 BYOK 通道', () => {
  it('端点校验：拒 http、内嵌凭据、私网与 IPv4 映射', () => {
    expect(validateChannel('http://api.example.com/v1/chat/completions').ok).toBe(false);
    expect(validateChannel('https://user:pass@api.example.com/v1').ok).toBe(false);
    expect(validateChannel('https://127.0.0.1/v1').ok).toBe(false);
    expect(validateChannel('https://[::ffff:7f00:1]/v1').ok).toBe(false);
    expect(validateChannel('https://api.example.com/v1/chat/completions').ok).toBe(true);
  });

  it('预设三档存在', () => {
    expect(PRESETS.map((p) => p.id)).toEqual(['openrouter', 'cn', 'custom']);
  });

  it('无 Key 直接 no_key，不发请求', async () => {
    let called = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      called = true;
      return new Response('{}');
    }) as typeof fetch;
    const result = await chat({ endpoint: 'https://api.example.com/v1/chat/completions', model: 'm', apiKey: '', messages: [{ role: 'user', content: 'x' }] });
    globalThis.fetch = originalFetch;
    expect(result.failure).toBe('no_key');
    expect(called).toBe(false);
  });

  it('三级降级：json_object 返回垃圾时退纯文本', async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      const content = calls === 1 ? '这不是 JSON' : '好的，记下了';
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    }) as typeof fetch;
    const result = await chat({ endpoint: 'https://api.example.com/v1/chat/completions', model: 'm', apiKey: 'k', messages: [{ role: 'user', content: '记餐' }] });
    globalThis.fetch = originalFetch;
    expect(result.ok).toBe(true);
    expect(result.content).toBe('好的，记下了');
    expect(result.degradation).toBe('text');
    expect(calls).toBe(2);
  });

  it('通道组装要过同意', async () => {
    const settings = { provider: 'custom', endpoint: 'https://api.example.com/v1/chat/completions', model: 'm', consentedHost: null, consentedModel: null };
    expect(await channelFromSettings(settings)).toBeNull();
  });
});

describe('S7 离线队列', () => {
  it('到点处理，失败退避，超限进 dead，可人工重试', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'c1', clientMsgId: 'm1', role: 'user', kind: 'text', text: '断网记餐', online: false });

    let shouldFail = true;
    const result = await processOutbox(db, async () => {
      if (shouldFail) throw new Error('解析器还没准备好');
    });
    expect(result.processed).toBe(0);
    let rows = await db.all('SELECT * FROM outbox');
    expect(rows[0]?.status).toBe('queued');
    expect(rows[0]?.attempts).toBe(1);
    expect(rows[0]?.next_attempt_at).not.toBeNull();

    for (let i = 0; i < 6; i += 1) {
      const at = new Date(Date.now() + (i + 1) * 600_000);
      await processOutbox(
        db,
        async () => {
          throw new Error('还是不行');
        },
        at,
      );
    }
    rows = await db.all('SELECT * FROM outbox');
    expect(rows[0]?.status).toBe('dead');

    expect(await retryOutbox(db, String(rows[0]!.id))).toBe(true);
    rows = await db.all('SELECT * FROM outbox');
    expect(rows[0]?.status).toBe('queued');

    const ok = await processOutbox(db, async () => undefined);
    expect(ok.processed).toBe(1);
    expect((await db.all('SELECT * FROM outbox'))[0]?.status).toBe('done');
    await db.close();
  });
});

describe('S8 分析与排膳', () => {
  it('有效日门控：正餐不足不下结论', async () => {
    const db = await fresh();
    const date = new Date().toISOString().slice(0, 10);
    const result = await analyzeDay(db, date);
    expect(result.valid).toBe(false);
    expect(result.findings[0]?.code).toBe('low_coverage');
    await db.close();
  });

  it('门控：只一餐判无效；靠「其他」凑数不算', async () => {
    const db = await fresh();
    const date = new Date().toISOString().slice(0, 10);
    await createCustomFood(db, { name: '零食', category: 'other', kcal_100: 200, protein_100: 2, fat_100: 10, carb_100: 25, fiber_100: null, sodium_100: null });
    await executeTool(db, req({ conversationId: 'c1', messageId: 'm1', args: { items: [
      { name: '零食', grams_low: 100, grams_high: 150, categories: ['other'] },
      { name: '零食', grams_low: 100, grams_high: 150, categories: ['other'] },
      { name: '零食', grams_low: 100, grams_high: 150, categories: ['other'] },
      { name: '零食', grams_low: 100, grams_high: 150, categories: ['other'] },
    ], meal_type: 'lunch' } }));
    const only = await analyzeDay(db, date);
    expect(only.valid).toBe(false);

    await executeTool(db, req({ conversationId: 'c1', messageId: 'm2', args: { items: [
      { name: '零食', grams_low: 100, grams_high: 150, categories: ['other'] },
      { name: '零食', grams_low: 100, grams_high: 150, categories: ['other'] },
    ], meal_type: 'dinner' }, callIndex: 1 }));
    const padded = await analyzeDay(db, date);
    expect(padded.valid).toBe(false); // 全靠「其他」凑数，四类主品类为 0
    await db.close();
  });

  it('记满两顿后给出缺口与轮换提醒', async () => {
    const db = await fresh();
    const date = new Date().toISOString().slice(0, 10);
    await createCustomFood(db, { name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3, carb_100: 28, fiber_100: null, sodium_100: null });
    await createCustomFood(db, { name: '菠菜', category: 'vegetable', kcal_100: 24, protein_100: 2.6, fat_100: 0.3, carb_100: 4.5, fiber_100: 1.7, sodium_100: 85 });
    await executeTool(db, req({ conversationId: 'c1', messageId: 'm1', args: { items: [
      { name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] },
      { name: '菠菜', grams_low: 200, grams_high: 250, categories: ['vegetable'] },
      { name: '苹果', grams_low: 150, grams_high: 200, categories: ['fruit'] },
    ], meal_type: 'lunch' } }));
    await executeTool(db, req({ conversationId: 'c1', messageId: 'm2', args: { items: [
      { name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] },
      { name: '菠菜', grams_low: 200, grams_high: 250, categories: ['vegetable'] },
      { name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] },
    ], meal_type: 'dinner' }, callIndex: 1 }));
    const result = await analyzeDay(db, date);
    expect(result.valid).toBe(true);
    // 门槛调高到 6 类 → 同一天判无效（门槛可调且生效）
    const strict = await analyzeDay(db, date, { minMeals: 2, minCategories: 6 });
    expect(strict.valid).toBe(false);
    const codes = result.findings.map((f) => f.code);
    expect(codes).toContain('missing_category');
    expect(codes).toContain('protein_rotation');
    await db.close();
  });

  it('排膳会避开忌口', async () => {
    const db = await fresh();
    await executeTool(db, req({ tool: 'remember', args: { kind: 'allergy', subject: '花生', predicate: '忌口', value: '不吃花生' } }));
    const suggestions = await proposePlan(db, new Date().toISOString().slice(0, 10));
    expect(suggestions.every((s) => s.dish !== '花生')).toBe(true);
    expect(suggestions.length).toBeGreaterThan(0);
    await db.close();
  });
});

describe('v3 种子锚点与校准', () => {
  it('种子仍是隐形锚：不展示层只用于匹配与估算', async () => {
    const db = await fresh();
    await installSeed(db, [
      {
        id: 'usda:1', name: '大米（生）', name_norm: '大米(生)', category: 'grain_potato', source: 'usda',
        source_ref: 'usda:fdc_id:1', state: 'raw', basis: 'per100g_as_sold', edible_pct: null,
        kcal_100: 365, protein_100: 7.1, fat_100: 0.7, carb_100: 80, fiber_100: 1.3, sodium_100: 5,
        calcium_100: 28, iron_100: 0.8, added_sugar_100: null, quality_flags: [], license_note: null,
        fetched_at: '2018-04', aliases: [{ alias: '大米', kind: 'seed' }], portions: [],
      },
    ], 'seed-v1');
    const receipt = await executeTool(db, req({ args: { items: [{ name: '大米', grams_low: 100, grams_high: 150, categories: ['grain_potato'] }] } }));
    expect(receipt.ok).toBe(true);
    const items = await db.all('SELECT * FROM meal_items');
    expect(items[0]?.kcal_100).toBe(365);
    await db.close();
  });
});

describe('帧5/帧6 数据源', () => {
  it('weekCoverage：逐日品类数与有效日判定，缺数据日为 0 且无效', async () => {
    const db = await fresh();
    const date = new Date().toISOString().slice(0, 10);
    await createCustomFood(db, { name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3, carb_100: 28, fiber_100: null, sodium_100: null });
    await executeTool(db, req({ conversationId: 'c1', messageId: 'm1', args: { items: [
      { name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] },
      { name: '菠菜', grams_low: 100, grams_high: 150, categories: ['vegetable'] },
      { name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] },
      { name: '苹果', grams_low: 100, grams_high: 150, categories: ['fruit'] },
    ], meal_type: 'lunch' } }));
    const week = await weekCoverage(db, date);
    expect(week).toHaveLength(7);
    const today = week[week.length - 1]!;
    expect(today.date).toBe(date);
    expect(today.covered).toBe(4);
    expect(today.valid).toBe(false); // 只有一个餐次，门槛是 2 个
    expect(week.slice(0, 6).every((p) => p.covered === 0 && !p.valid)).toBe(true);
    await db.close();
  });

  it('libraryRows：账本行带来源标签，kcal 由本地快照算，未知显 null 不显 0', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'c1', clientMsgId: 'm1', role: 'user', kind: 'voice', text: '早上喝了牛奶', online: true });
    const msg = (await db.all<{ id: string }>('SELECT id FROM messages'))[0]!.id;
    await executeTool(db, req({ conversationId: 'c1', messageId: msg, args: { items: [
      { name: '查无此物', grams_low: 100, grams_high: 120, categories: ['other'] },
    ] } }));
    const rows = await libraryRows(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe('语音');
    expect(rows[0]?.kcal).toBeNull();
    expect(sourceLabel(rows[0]!)).toContain('语音');
    await db.close();
  });
});
