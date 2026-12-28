/**
 * AI 全权写入链路单测。
 * 模型侧全部用录制内容（openAI function calling / JSON 数组两种格式），
 * 执行链全真实：契约校验 → 权限分级 → 幂等 → 事务 → 落库 → 审计。
 */
import { describe, expect, it } from 'vitest';
import type { Db } from '../db/port';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood } from '../db/repo';
import type { AiSettings } from '../ai/config';
import { ingest } from './runtime';
import {
  buildSystemPrompt,
  isHypothetical,
  parseToolCalls,
  runAgentLoop,
  type AgentLoopInput,
  type AgentLoopResult,
  type ChatRunner,
} from './agentLoop';
import type { ChatMessage, ChatResult } from './byok';

async function fresh(): Promise<Db> {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

const settings: AiSettings = {
  provider: 'test',
  endpoint: 'https://api.example.com/v1/chat/completions',
  model: 'test-model',
  consentedHost: 'api.example.com',
  consentedModel: 'test-model',
};

const channel = { endpoint: 'https://api.example.com/v1/chat/completions', model: 'test-model', apiKey: 'test-key' };

const ok = (content: string): ChatResult => ({ ok: true, content, promptTokens: 10, completionTokens: 5, degradation: null });
const fail = (failure: NonNullable<ChatResult['failure']>): ChatResult => ({
  ok: false, content: '', promptTokens: null, completionTokens: null, degradation: null, failure,
});

const runner = (content: string): ChatRunner => async () => ok(content);

const noodle = { items: [{ name: '牛肉面', grams_low: 300, grams_high: 400, categories: ['grain_potato'] }], meal_type: 'lunch' } as const;

/** A：OpenAI function calling 格式（arguments 字符串化） */
const openAi = (name: string, args: unknown): string =>
  JSON.stringify({ tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] });

/** B：JSON 数组格式（args 是对象） */
const arrayFmt = (tool: string, args: unknown): string => JSON.stringify([{ tool, args }]);

async function run(db: Db, content: string, over: Partial<AgentLoopInput> = {}, useDefaultChannel = false): Promise<AgentLoopResult> {
  return runAgentLoop({
    db,
    conversationId: 'conv',
    turnId: 'turn-1',
    clientMsgId: 'm-1',
    text: '中午吃了牛肉面',
    today: '2026-12-28',
    settings,
    ...(useDefaultChannel ? {} : { channel: async () => channel }),
    chat: runner(content),
    ...over,
  });
}

const count = async (db: Db, table: string): Promise<number> => (await db.all(`SELECT * FROM ${table}`)).length;

describe('parseToolCalls：两种格式兼容', () => {
  it('A：OpenAI function calling，arguments 是字符串化 JSON', () => {
    const calls = parseToolCalls(openAi('log', { items: [{ name: '米饭', grams_low: 1, grams_high: 2, categories: ['grain_potato'] }] }));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.tool).toBe('log');
    expect(calls[0]?.args).toEqual({ items: [{ name: '米饭', grams_low: 1, grams_high: 2, categories: ['grain_potato'] }] });
  });

  it('B：JSON 数组，args 是对象', () => {
    const calls = parseToolCalls(arrayFmt('query_analysis', { scope: 'week' }));
    expect(calls).toEqual([{ tool: 'query_analysis', args: { scope: 'week' } }]);
  });

  it('单个对象 {tool, args} 也认', () => {
    expect(parseToolCalls('{"tool":"remember","args":{"kind":"fact","subject":"a","predicate":"b","value":"c"}}')).toHaveLength(1);
  });

  it('```json 代码块里的调用能取出', () => {
    const content = `好的，记一下\n\`\`\`json\n${arrayFmt('log', noodle)}\n\`\`\``;
    expect(parseToolCalls(content)).toHaveLength(1);
  });

  it('纯文本没有任何调用', () => {
    expect(parseToolCalls('这餐大概五百卡')).toEqual([]);
  });

  it('JSON 里没有调用结构 → 空数组（不猜）', () => {
    expect(parseToolCalls('{"foo":"bar"}')).toEqual([]);
  });

  it('未知工具名照原样保留，交执行器契约层拒', () => {
    expect(parseToolCalls(arrayFmt('teleport', { x: 1 }))).toEqual([{ tool: 'teleport', args: { x: 1 } }]);
  });
});

describe('isHypothetical：假设 / 计划句判定', () => {
  it('七条假设句全判真', () => {
    const sentences = [
      '如果我今晚吃火锅会怎样',
      '明天中午吃牛肉面行不行',
      '假设我一周不吃蔬菜会缺什么',
      '要是刚才那杯奶茶没喝，今天是不是就达标了',
      '帮我算算吃两个汉堡热量多少（不记）',
      '如果我把早餐换成燕麦呢',
      '按现在这样吃一周会超吗',
    ];
    for (const s of sentences) expect(isHypothetical(s), s).toBe(true);
  });

  it('正常记餐 / 改错 / 删除句判假', () => {
    const sentences = [
      '中午吃了牛肉面一碗，加个卤蛋',
      '补一下昨晚的，喝了杯牛奶',
      '删掉今天早上的豆浆',
      '份量改成二两',
      '那顿其实是晚餐不是午餐',
      '我对花生过敏',
    ];
    for (const s of sentences) expect(isHypothetical(s), s).toBe(false);
  });
});

describe('AI 全权写入链路', () => {
  it('正常 log：写库 + 回执合成回复 + writes=1', async () => {
    const db = await fresh();
    const result = await run(db, openAi('log', noodle));
    expect(result.usedAi).toBe(true);
    expect(result.failure).toBeNull();
    expect(result.writes).toBe(1);
    expect(result.receipts).toHaveLength(1);
    expect(result.receipts[0]?.code).toBe('ok');
    expect(result.reply).toContain('写入 1 项');
    expect(await count(db, 'meal_records')).toBe(1);
    expect(await count(db, 'meal_items')).toBe(1);
    await db.close();
  });

  it('多个调用：log + query_analysis，receipts 2 / writes 1', async () => {
    const db = await fresh();
    const content = JSON.stringify([
      { tool: 'log', args: { ...noodle } },
      { tool: 'query_analysis', args: {} },
    ]);
    const result = await run(db, content);
    expect(result.receipts).toHaveLength(2);
    expect(result.writes).toBe(1);
    expect(result.receipts.map((r) => r.tool)).toEqual(['log', 'query_analysis']);
    expect(await count(db, 'meal_records')).toBe(1);
    await db.close();
  });

  it('营养值只来自本地库快照，模型文本里的数字不入库', async () => {
    const db = await fresh();
    await createCustomFood(db, {
      name: '牛肉面', category: 'grain_potato', kcal_100: 130, protein_100: 5, fat_100: 2, carb_100: 28, fiber_100: null, sodium_100: null,
    });
    const content = JSON.stringify({ text: '这餐约 500 kcal，蛋白质 20 g', tool_calls: [{ function: { name: 'log', arguments: JSON.stringify(noodle) } }] });
    const result = await run(db, content);
    const items = await db.all<{ kcal_100: number | null }>('SELECT kcal_100 FROM meal_items');
    expect(items[0]?.kcal_100).toBe(130);
    expect(result.writes).toBe(1);
    await db.close();
  });

  it('模型返回的营养数字被忽略：不进回复、不进库', async () => {
    const db = await fresh();
    const content = JSON.stringify({ text: '这顿约 500 kcal、蛋白质 20 g', tool_calls: [{ function: { name: 'log', arguments: JSON.stringify(noodle) } }] });
    const result = await run(db, content);
    expect(result.reply).not.toContain('500');
    expect(result.reply).not.toContain('kcal');
    expect(result.reply).not.toContain('蛋白质');
    const items = await db.all<{ kcal_100: number | null }>('SELECT kcal_100 FROM meal_items');
    expect(items[0]?.kcal_100).toBeNull(); // 本地查无此面 → 未知显 null，不采信模型数字
    await db.close();
  });

  it('非法参数被契约层拒：rejected/schema，零写入', async () => {
    const db = await fresh();
    const bad = { items: [{ name: '', grams_low: 0, grams_high: 99999, categories: ['nope'] }], meal_type: 'lunch' };
    const result = await run(db, openAi('log', bad));
    expect(result.usedAi).toBe(true);
    expect(result.writes).toBe(0);
    expect(result.receipts[0]?.status).toBe('rejected');
    expect(result.receipts[0]?.code).toBe('schema');
    expect(await count(db, 'meal_records')).toBe(0);
    expect(await count(db, 'meal_items')).toBe(0);
    await db.close();
  });

  it('未知工具被契约层拒（不崩、不写）', async () => {
    const db = await fresh();
    const result = await run(db, arrayFmt('teleport', { x: 1 }));
    expect(result.receipts[0]?.status).toBe('rejected');
    expect(result.receipts[0]?.code).toBe('schema');
    expect(await count(db, 'tool_calls')).toBe(0);
    await db.close();
  });

  it('无 Key → usedAi:false，零调用零写入', async () => {
    const db = await fresh();
    const result = await run(db, openAi('log', noodle), { channel: async () => null });
    expect(result.usedAi).toBe(false);
    expect(result.failure).toBe('no_key');
    expect(result.receipts).toHaveLength(0);
    expect(await count(db, 'meal_records')).toBe(0);
    await db.close();
  });

  it('已配置但未同意 → 默认通道解析返回 null → usedAi:false', async () => {
    const db = await fresh();
    const result = await run(db, openAi('log', noodle), { settings: { ...settings, consentedHost: null, consentedModel: null } }, true);
    expect(result.usedAi).toBe(false);
    expect(await count(db, 'meal_records')).toBe(0);
    await db.close();
  });

  it('模型调用失败（offline）→ usedAi:false，不编造回执', async () => {
    const db = await fresh();
    const result = await runAgentLoop({
      db, conversationId: 'conv', turnId: 'turn-1', clientMsgId: 'm-1', text: '中午吃了牛肉面', today: '2026-12-28',
      settings, channel: async () => channel, chat: async () => fail('offline'),
    });
    expect(result.usedAi).toBe(false);
    expect(result.failure).toBe('offline');
    expect(result.receipts).toHaveLength(0);
    expect(await count(db, 'meal_records')).toBe(0);
    await db.close();
  });

  it('模型只回文本：usedAi:true、零写入、回复用模型文本', async () => {
    const db = await fresh();
    const result = await run(db, '好的，记下了');
    expect(result.usedAi).toBe(true);
    expect(result.writes).toBe(0);
    expect(result.receipts).toHaveLength(0);
    expect(result.reply).toBe('好的，记下了');
    expect(await count(db, 'meal_records')).toBe(0);
    await db.close();
  });

  it('假设句：写调用被拦成零写入（usedAi 仍为 true）', async () => {
    const db = await fresh();
    const result = await run(db, openAi('log', noodle), { text: '如果我今晚吃火锅会怎样' });
    expect(result.usedAi).toBe(true);
    expect(result.hypothetical).toBe(true);
    expect(result.writes).toBe(0);
    expect(result.receipts).toHaveLength(0);
    expect(result.skipped).toEqual([{ tool: 'log', reason: '假设/计划类句子只允许分析工具' }]);
    expect(await count(db, 'meal_records')).toBe(0);
    expect(await count(db, 'meal_items')).toBe(0);
    await db.close();
  });

  it('假设句：只放行分析类工具，且仍零写入', async () => {
    const db = await fresh();
    const before = await db.all('SELECT * FROM meal_items');
    const result = await run(db, arrayFmt('query_analysis', {}), { text: '假设我一周不吃蔬菜会缺什么' });
    expect(result.usedAi).toBe(true);
    expect(result.writes).toBe(0);
    expect(result.receipts).toHaveLength(1);
    expect(result.receipts[0]?.tool).toBe('query_analysis');
    expect(await db.all('SELECT * FROM meal_items')).toEqual(before);
    expect(await count(db, 'meal_records')).toBe(0);
    await db.close();
  });

  it('幂等（第一层）：同 client_msg_id 重跑只写一次', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'conv', clientMsgId: 'm-1', role: 'user', kind: 'text', text: '中午吃了牛肉面', online: true });
    const messageId = (await db.all<{ id: string }>('SELECT id FROM messages WHERE client_msg_id = ?', ['m-1']))[0]!.id;
    const over = { clientMsgId: 'm-1', messageId };
    const first = await run(db, openAi('log', noodle), over);
    const second = await run(db, openAi('log', noodle), { ...over, turnId: 'turn-2' });
    expect(first.writes).toBe(1);
    expect(second.writes).toBe(0);
    expect(second.receipts[0]?.code).toBe('duplicate_client_msg');
    expect(await count(db, 'meal_records')).toBe(1);
    expect(await count(db, 'tool_calls')).toBe(1);
    await db.close();
  });

  it('幂等（第二层）：同 turnId:callIndex 重放直接复用回执', async () => {
    const db = await fresh();
    const over = { clientMsgId: null };
    const first = await run(db, openAi('log', noodle), over);
    const second = await run(db, openAi('log', noodle), { ...over, chat: runner(openAi('log', noodle)) });
    expect(first.receipts[0]?.code).toBe('ok');
    expect(second.receipts[0]?.code).toBe('duplicate');
    expect(second.receipts[0]?.summary).toContain('已经执行过');
    expect(await count(db, 'meal_records')).toBe(1);
    await db.close();
  });

  it('confirm：delete 未确认被拒，确认后才落库', async () => {
    const db = await fresh();
    const logged = await run(db, openAi('log', noodle));
    const recordId = (logged.receipts[0]?.payload as { recordId: string }).recordId;

    const denied = await run(db, openAi('delete', { record_id: recordId }), { turnId: 'turn-2' });
    expect(denied.receipts[0]?.status).toBe('rejected');
    expect(denied.receipts[0]?.needsConfirm).toBe(true);
    expect(await count(db, 'meal_records')).toBe(1);

    const done = await run(db, openAi('delete', { record_id: recordId }), { turnId: 'turn-3', confirm: true });
    expect(done.receipts[0]?.ok).toBe(true);
    expect(await count(db, 'meal_records')).toBe(1); // 软删：行还在，deleted_at 已置
    expect(await db.all('SELECT * FROM meal_records WHERE deleted_at IS NULL')).toHaveLength(0);
    await db.close();
  });

  it('remember 端到端写记忆表', async () => {
    const db = await fresh();
    const result = await run(db, arrayFmt('remember', { kind: 'allergy', subject: '花生', predicate: '忌口', value: '不吃花生' }));
    expect(result.writes).toBe(1);
    expect(await count(db, 'memory_facts')).toBe(1);
    await db.close();
  });

  it('system prompt 明示红线：只做识别排序、禁营养数字、必须类型化 tool_calls', async () => {
    const prompt = buildSystemPrompt('2026-12-28');
    expect(prompt).toContain('只做识别与排序');
    expect(prompt).toContain('不输出营养数字');
    expect(prompt).toContain('tool_calls');
    expect(prompt).toContain('query_analysis');
  });

  it('请求里带 system prompt + 本轮用户原话，且不重复末尾同文', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'conv', clientMsgId: 'm-1', role: 'user', kind: 'text', text: '中午吃了牛肉面', online: true });
    let captured: ChatMessage[] = [];
    const chat: ChatRunner = async (_db, request) => {
      captured = request.messages;
      return ok('[]');
    };
    await runAgentLoop({
      db, conversationId: 'conv', turnId: 'turn-1', clientMsgId: 'm-1', messageId: null,
      text: '中午吃了牛肉面', today: '2026-12-28', settings, channel: async () => channel, chat,
    });
    expect(captured[0]?.role).toBe('system');
    const users = captured.filter((m) => m.role === 'user');
    expect(users).toHaveLength(1);
    expect(users[0]?.content).toBe('中午吃了牛肉面');
    await db.close();
  });
});
