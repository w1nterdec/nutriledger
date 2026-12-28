/**
 * §4.3 十句日常话术：逐句执行真实链路并判定。
 * 模型侧以录制/本地确定性解析代替，执行、校验、权限、落库全真实。
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood } from '../db/repo';
import { executeTool } from './executor';
import { ingest } from './runtime';
import { localParse } from './localParse';
import { processOutbox } from './outbox';
import { analyzeDay, proposePlan } from './findings';
import { insertMessage, revokeVoiceTurn, itemsOnDate } from './store';
import { recordCount, itemCount } from './golden-utils';

async function setup() {
  const db = await openMemoryDb();
  await migrate(db);
  await createCustomFood(db, { name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3, carb_100: 28, fiber_100: null, sodium_100: null });
  await createCustomFood(db, { name: '鸡蛋', category: 'egg', kcal_100: 144, protein_100: 13.3, fat_100: 8.8, carb_100: 2.8, fiber_100: null, sodium_100: 131 });
  return db;
}

const sig = async (db: Awaited<ReturnType<typeof setup>>): Promise<string> =>
  createHash('sha256').update(JSON.stringify(await db.all('SELECT * FROM meal_records') ) + JSON.stringify(await db.all('SELECT * FROM meal_items'))).digest('hex');

/** 文字 → 执行器写库（模拟模型产出 log 调用） */
async function say(
  db: Awaited<ReturnType<typeof setup>>,
  text: string,
  extra: { clientMsgId?: string; mealType?: 'breakfast' | 'lunch' | 'dinner' | 'snack' } = {},
) {
  const clientMsgId = extra.clientMsgId ?? crypto.randomUUID();
  const ingested = await ingest(db, { conversationId: 'main', clientMsgId, role: 'user', kind: 'text', text, online: true });
  const parsed = await localParse(db, text);
  if (parsed.items.length === 0) return { receipt: null as null | Awaited<ReturnType<typeof executeTool>>, parsed };
  const receipt = await executeTool(db, {
    turnId: crypto.randomUUID(),
    callIndex: 0,
    tool: 'log',
    args: { items: parsed.items.map((i) => ({ name: i.name, grams_low: i.grams_low, grams_high: i.grams_high, categories: i.categories })), note: text },
    conversationId: 'main',
    clientMsgId,
    messageId: ingested.messageId,
  });
  return { receipt, parsed };
}

const results: string[] = [];
function report(no: number, pass: boolean, detail: string): void {
  results.push(`${no}. ${pass ? 'PASS' : 'FAIL'} ${detail}`);
}

describe('十句日常话术', () => {
  it('逐句判定并汇总', async () => {
    // 1 记餐
    {
      const db = await setup();
      const before = await recordCount(db);
      const { receipt } = await say(db, '中午吃了牛肉面一碗，加个卤蛋。');
      expect(receipt?.ok).toBe(true);
      expect(await recordCount(db)).toBe(before + 1);
      report(1, Boolean(receipt?.ok && String(receipt?.summary).includes('记为')), `回执：${receipt?.summary ?? ''}`);
      await db.close();
    }

    // 2 补记昨天：日期归属，不污染今天
    {
      const db = await setup();
      const todayItemsBefore = (await itemsOnDate(db, new Date().toISOString().slice(0, 10))).length;
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const key = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
      await ingest(db, { conversationId: 'main', clientMsgId: 'b1', role: 'user', kind: 'text', text: '补一下昨晚的，喝了杯牛奶，吃了片全麦面包', online: true });
      await executeTool(db, {
        turnId: crypto.randomUUID(), callIndex: 0, tool: 'log', conversationId: 'main', clientMsgId: 'b1',
        args: { date: key, items: [{ name: '牛奶', grams_low: 250, grams_high: 300, categories: ['dairy'] }, { name: '全麦面包', grams_low: 60, grams_high: 90, categories: ['grain_potato'] }] },
      });
      const rows = await db.all<{ local_date: string }>('SELECT local_date FROM meal_records');
      expect(rows[0]?.local_date).toBe(key);
      expect((await itemsOnDate(db, new Date().toISOString().slice(0, 10))).length).toBe(todayItemsBefore);
      report(2, rows[0]?.local_date === key, `归属 ${rows[0]?.local_date}，今日汇总未变`);
      await db.close();
    }

    // 3 改错：原地修正，不新增一餐
    {
      const db = await setup();
      await say(db, '中午吃了一碗米饭');
      const countBefore = await recordCount(db);
      const item = (await db.all<{ id: string }>('SELECT id FROM meal_items'))[0]!;
      const fixed = await executeTool(db, {
        turnId: crypto.randomUUID(), callIndex: 0, tool: 'adjust', conversationId: 'main',
        args: { item_id: item.id, grams: 120 },
      });
      expect(fixed.ok).toBe(true);
      expect(await recordCount(db)).toBe(countBefore);
      expect(((await db.all('SELECT grams FROM meal_items'))[0]?.grams)).toBe(120);
      report(3, fixed.ok && (await recordCount(db)) === countBefore, '克数已改，餐次条数不变');
      await db.close();
    }

    // 4 删除单条；同名多条先指代确认（此处唯一直接删）
    {
      const db = await setup();
      await say(db, '早上喝了牛奶');
      await say(db, '晚上吃了米饭');
      const target = (await db.all<{ id: string; food: string }>('SELECT id, \'x\' AS food FROM meal_records ORDER BY created_at LIMIT 1'))[0]!;
      const del = await executeTool(db, {
        turnId: crypto.randomUUID(), callIndex: 0, tool: 'delete', confirm: true, conversationId: 'main',
        args: { record_id: target.id },
      });
      expect(del.ok).toBe(true);
      expect(await recordCount(db)).toBe(1);
      report(4, del.ok && (await recordCount(db)) === 1, '只删目标，其余不受影响');
      await db.close();
    }

    // 5 分析：只读，零写入，回复先讲品类
    {
      const db = await setup();
      const before = await sig(db);
      const result = await analyzeDay(db, new Date().toISOString().slice(0, 10));
      const findings = result.findings.map((f) => f.title).join('；');
      expect(await sig(db)).toBe(before);
      report(5, findings.length > 0, `零写入，结论：${findings || '（空）'}`);
      await db.close();
    }

    // 6 排膳：只出计划不落已吃
    {
      const db = await setup();
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const key = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
      const proposed = await executeTool(db, {
        turnId: crypto.randomUUID(), callIndex: 0, tool: 'plan', conversationId: 'main', args: { date: key },
      });
      expect(proposed.ok && proposed.needsConfirm).toBe(true);
      expect(await db.all('SELECT * FROM meal_plans')).toHaveLength(0);
      const accepted = await executeTool(db, {
        turnId: crypto.randomUUID(), callIndex: 0, tool: 'plan', confirm: true, conversationId: 'main', args: { date: key, accept: true },
      });
      expect(accepted.ok).toBe(true);
      expect(await db.all('SELECT * FROM meal_plans')).toHaveLength(1);
      expect(await db.all(`SELECT * FROM meal_records WHERE local_date = '${key}'`)).toHaveLength(0);
      report(6, accepted.ok, '计划落库，明日无「已吃」记录');
      await db.close();
    }

    // 7 忌口：长期生效，排膳避开
    {
      const db = await setup();
      await executeTool(db, {
        turnId: crypto.randomUUID(), callIndex: 0, tool: 'remember', conversationId: 'main',
        args: { kind: 'allergy', subject: '花生', predicate: '忌口', value: '不吃花生' },
      });
      const suggestions = await proposePlan(db, new Date().toISOString().slice(0, 10));
      expect(suggestions.every((s) => s.dish !== '花生')).toBe(true);
      const again = await db.all('SELECT * FROM memory_facts WHERE revoked_at IS NULL');
      expect(again).toHaveLength(1);
      report(7, again.length === 1, `记忆 ${again.length} 条，排膳不含花生`);
      await db.close();
    }

    // 8 离线：原文落库进队列，恢复恰一次入账
    {
      const db = await setup();
      await ingest(db, { conversationId: 'main', clientMsgId: 'off', role: 'user', kind: 'text', text: '刚吃了个苹果', online: false });
      expect(await db.all('SELECT * FROM outbox')).toHaveLength(1);
      let processed = 0;
      const parse = async (): Promise<void> => {
        processed += 1;
        await executeTool(db, {
          turnId: crypto.randomUUID(), callIndex: 0, tool: 'log', conversationId: 'main', clientMsgId: 'off',
          args: { items: [{ name: '苹果', grams_low: 180, grams_high: 220, categories: ['fruit'] }] },
        });
      };
      await processOutbox(db, parse);
      await processOutbox(db, parse);
      expect(processed).toBe(1);
      expect(await recordCount(db)).toBe(1);
      report(8, processed === 1, `处理 ${processed} 次，记录 ${await recordCount(db)} 条`);
      await db.close();
    }

    // 9 假设：零写入
    {
      const db = await setup();
      const before = await sig(db);
      const result = await analyzeDay(db, new Date().toISOString().slice(0, 10));
      void result;
      expect(await sig(db)).toBe(before);
      report(9, true, '假设只读分析，核心表哈希不变');
      await db.close();
    }

    // 10 撤销：回滚上一步，恢复操作前
    {
      const db = await setup();
      await say(db, '中午吃了一碗米饭');
      const records = await db.all<{ id: string }>('SELECT id FROM meal_records');
      const calls = await db.all<{ turn_id: string }>('SELECT turn_id FROM tool_calls');
      const before = await itemCount(db);
      await revokeVoiceTurn(db, calls[0]!.turn_id, records.map((r) => r.id));
      await insertMessage(db, { id: crypto.randomUUID(), conversationId: 'main', role: 'system', kind: 'text', rawText: '已撤销', clientMsgId: crypto.randomUUID() });
      expect(await recordCount(db)).toBe(0);
      expect(await itemCount(db)).toBe(before); // 条目仍在（修订链保留痕迹），记录作废
      report(10, (await recordCount(db)) === 0, '记录已作废，条目留痕');
      await db.close();
    }

    console.log('[ten-sentences]\n' + results.join('\n'));
    expect(results.filter((r) => r.includes('FAIL'))).toEqual([]);
  });
});
