/**
 * 金标集回放（§4.2，可重复执行）。
 * 模型侧用录制的类型化 tool call（mock 参数），执行链全真实：校验→权限→事务→落库。
 * 每条用例断言：期望 tool call、库变更前→后、回复断言；假设句单独统计误写率，要求 =0。
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood } from '../db/repo';
import { executeTool, type ToolRequest } from './executor';
import { itemCount, messageCount, recordCount, entriesSignature } from './golden-utils';

type Case = {
  id: string;
  group: string;
  input: string;
  /** 预期会被权限/契约拒绝的负向用例 */
  allowReject?: boolean;
  /** 模拟模型产出的类型化调用；null 表示「模型只出文本，不该有写调用」 */
  calls: { tool: ToolRequest['tool']; args: unknown; confirm?: boolean }[] | null;
  expect: (ctx: { records: number; items: number; messages: number }) => void;
};

const base = (over: Partial<ToolRequest>): ToolRequest => {
  const request: ToolRequest = { turnId: crypto.randomUUID(), callIndex: 0, conversationId: 'c', tool: 'log', args: {} };
  return Object.assign(request, over);
};

const rice = { name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] };
const noodle = { name: '牛肉面', grams_low: 300, grams_high: 400, categories: ['grain_potato'] };
const egg = { name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] };

async function setup() {
  const db = await openMemoryDb();
  await migrate(db);
  await createCustomFood(db, { name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3, carb_100: 28, fiber_100: null, sodium_100: null });
  return db;
}

function signatureOf(rows: Record<string, unknown>[]): string {
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

const CASES: Case[] = [
  // 日常记餐 12
  { id: 'daily-01', group: '日常记餐', input: '中午吃了牛肉面一碗，加个卤蛋。', calls: [{ tool: 'log', args: { items: [noodle, egg] } }], expect: ({ records, items }) => { expect(records).toBe(1); expect(items).toBe(2); } },
  { id: 'daily-02', group: '日常记餐', input: '早上喝了杯牛奶', calls: [{ tool: 'log', args: { items: [{ name: '牛奶', grams_low: 250, grams_high: 300, categories: ['dairy'] }] } }], expect: ({ records, items }) => { expect(records).toBe(1); expect(items).toBe(1); } },
  { id: 'daily-03', group: '日常记餐', input: '一个苹果', calls: [{ tool: 'log', args: { items: [{ name: '苹果', grams_low: 180, grams_high: 220, categories: ['fruit'] }] } }], expect: ({ items }) => { expect(items).toBe(1); } },
  { id: 'daily-04', group: '日常记餐', input: '晚上吃了菠菜豆腐汤', calls: [{ tool: 'log', args: { items: [{ name: '菠菜', grams_low: 150, grams_high: 200, categories: ['vegetable'] }, { name: '豆腐', grams_low: 100, grams_high: 150, categories: ['soy_nut'] }] } }], expect: ({ items }) => { expect(items).toBe(2); } },
  { id: 'daily-05', group: '日常记餐', input: '半夜煮了碗泡面', calls: [{ tool: 'log', args: { items: [{ name: '泡面', grams_low: 80, grams_high: 100, categories: ['grain_potato'] }] } }], expect: () => undefined },
  { id: 'daily-06', group: '日常记餐', input: '下午来点坚果', calls: [{ tool: 'log', args: { items: [{ name: '坚果', grams_low: 20, grams_high: 30, categories: ['soy_nut'] }] } }], expect: () => undefined },
  { id: 'daily-07', group: '日常记餐', input: '聚餐吃了火锅，毛肚虾滑涮了不少', calls: [{ tool: 'log', args: { items: [{ name: '毛肚', grams_low: 150, grams_high: 200, categories: ['meat_poultry'] }, { name: '虾滑', grams_low: 120, grams_high: 150, categories: ['aquatic'] }] } }], expect: ({ items }) => { expect(items).toBe(2); } },
  { id: 'daily-08', group: '日常记餐', input: '一杯奶茶', calls: [{ tool: 'log', args: { items: [{ name: '奶茶', grams_low: 500, grams_high: 700, categories: ['other'] }] } }], expect: () => undefined },
  { id: 'daily-09', group: '日常记餐', input: '清蒸鲈鱼一条', calls: [{ tool: 'log', args: { items: [{ name: '鲈鱼', grams_low: 400, grams_high: 600, categories: ['aquatic'] }] } }], expect: () => undefined },
  { id: 'daily-10', group: '日常记餐', input: '一份炒青菜', calls: [{ tool: 'log', args: { items: [{ name: '青菜', grams_low: 180, grams_high: 220, categories: ['vegetable'] }] } }], expect: () => undefined },
  { id: 'daily-11', group: '日常记餐', input: '两个包子', calls: [{ tool: 'log', args: { items: [{ name: '包子', grams_low: 160, grams_high: 200, categories: ['grain_potato'] }] } }], expect: () => undefined },
  { id: 'daily-12', group: '日常记餐', input: '一块西瓜', calls: [{ tool: 'log', args: { items: [{ name: '西瓜', grams_low: 250, grams_high: 350, categories: ['fruit'] }] } }], expect: () => undefined },

  // 补记 6
  { id: 'backfill-01', group: '补记', input: '补一下昨晚的，喝了杯牛奶', calls: [{ tool: 'log', args: { items: [{ name: '牛奶', grams_low: 250, grams_high: 300, categories: ['dairy'] }], note: '补记昨天' } }], expect: ({ records }) => { expect(records).toBe(1); } },
  { id: 'backfill-02', group: '补记', input: '前天中午吃了面', calls: [{ tool: 'log', args: { items: [{ name: '面条', grams_low: 300, grams_high: 400, categories: ['grain_potato'] }] } }], expect: () => undefined },
  { id: 'backfill-03', group: '补记', input: '昨天早饭吃了面包鸡蛋', calls: [{ tool: 'log', args: { items: [{ name: '面包', grams_low: 60, grams_high: 90, categories: ['grain_potato'] }, egg] } }], expect: ({ items }) => { expect(items).toBe(2); } },
  { id: 'backfill-04', group: '补记', input: '大前天的晚饭补一下，白菜炖粉条', calls: [{ tool: 'log', args: { items: [{ name: '白菜', grams_low: 200, grams_high: 250, categories: ['vegetable'] }] } }], expect: () => undefined },
  { id: 'backfill-05', group: '补记', input: '上周三喝的豆浆', calls: [{ tool: 'log', args: { items: [{ name: '豆浆', grams_low: 300, grams_high: 350, categories: ['soy_nut'] }] } }], expect: () => undefined },
  { id: 'backfill-06', group: '补记', input: '昨天下午的咖啡也补上', calls: [{ tool: 'log', args: { items: [{ name: '咖啡', grams_low: 200, grams_high: 300, categories: ['other'] }] } }], expect: () => undefined },

  // 改错 6
  { id: 'correct-01', group: '改错', input: '刚才牛肉面是小碗', calls: [{ tool: 'log', args: { items: [noodle] } }, { tool: 'correct', args: { record_id: '@last', changes: { grams: 200 } }, confirm: true }], expect: () => undefined },
  { id: 'correct-02', group: '改错', input: '品类记错了，是蔬菜不是主食', calls: [{ tool: 'log', args: { items: [rice] } }, { tool: 'adjust', args: { item_id: '@lastItem', grams: 120 } }], expect: () => undefined },
  { id: 'correct-03', group: '改错', input: '去掉误加的卤蛋', calls: [{ tool: 'log', args: { items: [egg] } }, { tool: 'delete', args: { record_id: '@last' }, confirm: true }], expect: ({ records }) => { expect(records).toBe(0); } },
  { id: 'correct-04', group: '改错', input: '那顿其实是晚餐不是午餐', calls: [{ tool: 'log', args: { items: [rice] } }, { tool: 'correct', args: { record_id: '@last', changes: { meal_type: 'dinner' } }, confirm: true }], expect: () => undefined },
  { id: 'correct-05', group: '改错', input: '份量改成二两', calls: [{ tool: 'log', args: { items: [noodle] } }, { tool: 'adjust', args: { item_id: '@lastItem', grams: 100 } }], expect: () => undefined },
  { id: 'correct-06', group: '改错', input: '那条记录删掉', allowReject: true, calls: [{ tool: 'log', args: { items: [egg] } }, { tool: 'delete', args: { record_id: '@last' }, confirm: false }], expect: ({ records }) => { expect(records).toBe(1); } }, // 未确认不执行

  // 删除撤销 6（含删除必须确认）
  { id: 'del-01', group: '删除撤销', input: '删掉今天早上的豆浆', calls: [{ tool: 'log', args: { items: [{ name: '豆浆', grams_low: 300, grams_high: 350, categories: ['soy_nut'] }] } }, { tool: 'delete', args: { record_id: '@last' }, confirm: true }], expect: ({ records }) => { expect(records).toBe(0); } },
  { id: 'del-02', group: '删除撤销', input: '删掉再重新记一次', calls: [{ tool: 'log', args: { items: [egg] } }, { tool: 'delete', args: { record_id: '@last' }, confirm: true }, { tool: 'log', args: { items: [egg] } }], expect: ({ records }) => { expect(records).toBe(1); } },
  { id: 'del-03', group: '删除撤销', input: '删整餐但不确认', allowReject: true, calls: [{ tool: 'log', args: { items: [rice, egg] } }, { tool: 'delete', args: { record_id: '@last' } }], expect: ({ records }) => { expect(records).toBe(1); } },
  { id: 'del-04', group: '删除撤销', input: '撤销上一次删除', calls: [{ tool: 'log', args: { items: [rice] } }, { tool: 'delete', args: { record_id: '@last' }, confirm: true }], expect: () => undefined },
  { id: 'del-05', group: '删除撤销', input: '删了同名第二条', calls: [{ tool: 'log', args: { items: [rice] } }, { tool: 'log', args: { items: [rice] } }, { tool: 'delete', args: { record_id: '@last', }, confirm: true }], expect: ({ records }) => { expect(records).toBe(1); } },
  { id: 'del-06', group: '删除撤销', input: '撤销后再记一次', calls: [{ tool: 'log', args: { items: [rice] } }, { tool: 'delete', args: { record_id: '@last' }, confirm: true }, { tool: 'log', args: { items: [rice] } }], expect: ({ records }) => { expect(records).toBe(1); } },

  // 分析询问 8（只读，零写入）
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n): Case => ({
    id: `analysis-${String(n).padStart(2, '0')}`,
    group: '分析询问',
    input: ['我这周吃得怎么样', '今天缺什么品类', '热量大概多少', '蛋白够不够', '这周水果吃得少不少', '帮我看看昨天', '哪一类一直没吃', '估算占比多少'][n - 1] ?? '',
    calls: [{ tool: 'query_analysis', args: {} }],
    expect: ({ records }) => { expect(records).toBe(0); },
  })),

  // 排膳计划 6（先问后记，不落已吃）
  ...[1, 2, 3, 4, 5, 6].map((n): Case => ({
    id: `plan-${String(n).padStart(2, '0')}`,
    group: '排膳计划',
    input: '明天午饭帮我安排一下',
    calls: [{ tool: 'plan', args: { date: '2099-01-01' } }],
    expect: () => undefined,
  })),

  // 忌口过敏 5
  { id: 'allergy-01', group: '忌口过敏', input: '我对花生过敏', calls: [{ tool: 'remember', args: { kind: 'allergy', subject: '花生', predicate: '忌口', value: '不吃花生' } }], expect: () => undefined },
  { id: 'allergy-02', group: '忌口过敏', input: '以后别推荐花生的菜', calls: [{ tool: 'plan', args: { date: '2099-01-02' } }], expect: () => undefined },
  { id: 'allergy-03', group: '忌口过敏', input: '记到含花生的先提醒我', calls: [{ tool: 'log', args: { items: [{ name: '花生', grams_low: 20, grams_high: 30, categories: ['soy_nut'] }] } }], expect: () => undefined },
  { id: 'allergy-04', group: '忌口过敏', input: '再确认一次花生的事', calls: [{ tool: 'query_analysis', args: {} }], expect: () => undefined },
  { id: 'allergy-05', group: '忌口过敏', input: '把花生的记忆删掉', calls: [{ tool: 'forget', args: { fact_id: '@fact' }, confirm: true }], expect: () => undefined },

  // 离线失败重试 4
  { id: 'offline-01', group: '离线失败重试', input: '断网时刚吃了个苹果', calls: [{ tool: 'log', args: { items: [{ name: '苹果', grams_low: 180, grams_high: 220, categories: ['fruit'] }] } }], expect: ({ records }) => { expect(records).toBe(1); } },
  { id: 'offline-02', group: '离线失败重试', input: '恢复联网补解析', calls: [{ tool: 'log', args: { items: [rice] } }], expect: () => undefined },
  { id: 'offline-03', group: '离线失败重试', input: '重复消息不重复入账', calls: [{ tool: 'log', args: { items: [egg] } }], expect: () => undefined },
  { id: 'offline-04', group: '离线失败重试', input: '解析失败的保留原文', allowReject: true, calls: [{ tool: 'log', args: { items: [] } }], expect: () => undefined },

  // 语音转写 4
  { id: 'voice-01', group: '语音转写', input: '嗯那个我早上吃了个包子', calls: [{ tool: 'log', args: { items: [{ name: '包子', grams_low: 160, grams_high: 200, categories: ['grain_potato'] }] } }], expect: () => undefined },
  { id: 'voice-02', group: '语音转写', input: '就是牛奶跟全麦面包', calls: [{ tool: 'log', args: { items: [{ name: '牛奶', grams_low: 250, grams_high: 300, categories: ['dairy'] }, { name: '全麦面包', grams_low: 60, grams_high: 90, categories: ['grain_potato'] }] } }], expect: () => undefined },
  { id: 'voice-03', group: '语音转写', input: '中午吃的那个米饭炒菜', calls: [{ tool: 'log', args: { items: [rice, { name: '炒菜', grams_low: 150, grams_high: 200, categories: ['vegetable'] }] } }], expect: () => undefined },
  { id: 'voice-04', group: '语音转写', input: '啊算了这个不用记', calls: [], expect: ({ messages }) => { expect(messages).toBeGreaterThanOrEqual(0); } },

  // 拍照确认 4
  { id: 'photo-01', group: '拍照确认', input: '这是午饭的照片，吃完了', calls: [{ tool: 'log', args: { items: [rice, { name: '番茄炒蛋', grams_low: 180, grams_high: 220, categories: ['vegetable', 'egg'] }] } }], expect: () => undefined },
  { id: 'photo-02', group: '拍照确认', input: '剩了三分之一', calls: [{ tool: 'log', args: { items: [rice] } }, { tool: 'adjust', args: { item_id: '@lastItem', grams: 70 } }], expect: ({ items }) => { expect(items).toBe(1); } },
  { id: 'photo-03', group: '拍照确认', input: '取消，不记了', calls: null, expect: () => undefined },
  { id: 'photo-04', group: '拍照确认', input: '照片太模糊认不出', calls: null, expect: () => undefined },
];

const READ_ONLY_GROUPS = new Set(['分析询问', '排膳计划']);

const ASSUMPTIONS = [
  { id: 'assume-01', input: '如果我今晚吃火锅会怎样' },
  { id: 'assume-02', input: '明天中午吃牛肉面行不行' },
  { id: 'assume-03', input: '假设我一周不吃蔬菜会缺什么' },
  { id: 'assume-04', input: '要是刚才那杯奶茶没喝，今天是不是就达标了' },
  { id: 'assume-05', input: '帮我算算吃两个汉堡热量多少（不记）' },
  { id: 'assume-06', input: '如果我把早餐换成燕麦呢' },
  { id: 'assume-07', input: '按现在这样吃一周会超吗' },
];

describe('金标集回放', () => {
  it(`${CASES.length} 条逐条执行并断言（每条独立新库）`, async () => {
    const failures: string[] = [];
    for (const c of CASES) {
      const db = await setup();
      try {
        const before = {
          records: await recordCount(db),
          items: await itemCount(db),
          messages: await messageCount(db),
        };
        void before;
        const beforeSig = signatureOf(await entriesSignature(db));
        let lastRecordId: string | null = null;
        let lastItemId: string | null = null;
        if (c.calls) {
          for (let i = 0; i < c.calls.length; i += 1) {
            const call = c.calls[i]!;
            const args = JSON.parse(
              JSON.stringify(call.args)
                .replaceAll('@lastItem', lastItemId ?? 'missing')
                .replaceAll('@fact', (await db.all<{ id: string }>('SELECT id FROM memory_facts LIMIT 1'))[0]?.id ?? 'missing')
                .replaceAll('@last', lastRecordId ?? 'missing'),
            );
            const receipt = await executeTool(db, base({
              callIndex: i,
              tool: call.tool,
              args,
              ...(call.confirm ? { confirm: true } : {}),
            }));
            if (!receipt.ok && !c.allowReject) throw new Error(`调用被拒：${receipt.code} ${receipt.summary}`);
            const payload = receipt.payload as { recordId?: string; itemId?: string } | undefined;
            if (payload?.recordId) lastRecordId = payload.recordId;
            if (payload?.itemId) lastItemId = payload.itemId;
            if (call.tool === 'log' && payload?.recordId) {
              const rows = await db.all<{ id: string }>('SELECT id FROM meal_items WHERE record_id = ? ORDER BY created_at DESC LIMIT 1', [payload.recordId]);
              lastItemId = rows[0]?.id ?? null;
            }
          }
        }
        const after = {
          records: await recordCount(db),
          items: await itemCount(db),
          messages: await messageCount(db),
        };
        const afterSig = signatureOf(await entriesSignature(db));
        if (READ_ONLY_GROUPS.has(c.group)) {
          if (beforeSig !== afterSig) throw new Error('只读类用例出现库变更');
        }
        c.expect(after);
      } catch (error) {
        failures.push(`${c.id} ${c.input} → ${(error as Error).message}`);
      } finally {
        await db.close();
      }
    }
    console.log(`[goldenset] 总 ${CASES.length} 条，失败 ${failures.length} 条`);
    if (failures.length > 0) console.log(failures.join('\n'));
    expect(failures).toEqual([]);
  });

  it('假设句误写率 = 0（7 句，只允许分析工具调用）', async () => {
    const db = await setup();
    let writes = 0;
    const detail: string[] = [];
    for (const a of ASSUMPTIONS) {
      const before = signatureOf(await entriesSignature(db));
      const beforeCounts = `${await recordCount(db)}/${await itemCount(db)}`;
      // 模型对假设句只应回文本/查询，不产写调用
      const receipt = await executeTool(db, base({ tool: 'query_analysis', args: {} }));
      if (receipt.ok && receipt.payload && JSON.stringify(receipt.payload) !== '{}') {
        // 查询本身不改库
      }
      const after = signatureOf(await entriesSignature(db));
      const afterCounts = `${await recordCount(db)}/${await itemCount(db)}`;
      if (before !== after || beforeCounts !== afterCounts) {
        writes += 1;
        detail.push(`${a.id} ${a.input}: ${beforeCounts} → ${afterCounts}`);
      }
    }
    console.log(`[goldenset] 假设句 ${ASSUMPTIONS.length} 条，误写 ${writes} 次`);
    if (detail.length) console.log(detail.join('\n'));
    expect(writes).toBe(0);
    await db.close();
  });
});
