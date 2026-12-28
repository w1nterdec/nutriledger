import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { withTransaction } from '../db/port';
import { createCustomFood } from '../db/repo';
import { executeTool, type ToolRequest } from './executor';
import { ingest, buildContext } from './runtime';
import { processOutbox } from './outbox';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

const base = (over: Partial<ToolRequest>): ToolRequest => ({
  turnId: 'turn',
  callIndex: 0,
  tool: 'log',
  conversationId: 'conv',
  messageId: null,
  args: { items: [{ name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] }], meal_type: 'lunch' },
  ...over,
});

describe('幂等三层（风暴测试，以最终库状态断言）', () => {
  it('第一层：同一 client_msg_id 连发 10 次只一个 turn 一批记录', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'conv', clientMsgId: 'm-storm', role: 'user', kind: 'text', text: '中午吃了牛肉面一碗，加个卤蛋', online: true });
    const request = base({
      clientMsgId: 'm-storm',
      messageId: (await db.all<{ id: string }>('SELECT id FROM messages WHERE client_msg_id = ?', ['m-storm']))[0]!.id,
      args: { items: [{ name: '牛肉面', grams_low: 300, grams_high: 400, categories: ['grain_potato'] }], meal_type: 'lunch' },
    });
    let receipts = [];
    for (let i = 0; i < 10; i += 1) receipts.push(await executeTool(db, request));
    expect(receipts.every((r) => r.ok)).toBe(true);
    expect(await db.all('SELECT * FROM meal_records')).toHaveLength(1);
    expect(await db.all('SELECT * FROM agent_turns')).toHaveLength(1);
    expect(await db.all('SELECT * FROM tool_calls')).toHaveLength(1);
    await db.close();
  });

  it('第二层：同一 turn 的 tool call 序列重放两遍，记录数不变', async () => {
    const db = await fresh();
    const first = [await executeTool(db, base({ callIndex: 0 })), await executeTool(db, base({ callIndex: 1, args: { items: [{ name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] }], meal_type: 'lunch' } }))];
    const countAfterFirst = (await db.all('SELECT * FROM meal_items')).length;
    const replay = [await executeTool(db, base({ callIndex: 0 })), await executeTool(db, base({ callIndex: 1, args: { items: [{ name: '鸡蛋', grams_low: 50, grams_high: 60, categories: ['egg'] }], meal_type: 'lunch' } }))];
    expect(replay.map((r) => r.code)).toEqual(['duplicate', 'duplicate']);
    expect((await db.all('SELECT * FROM meal_items')).length).toBe(countAfterFirst);
    await db.close();
  });

  it('第三层：同餐次同原话高度相似 + 克数品类重合 → 拦截转询问，不落库', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'conv', clientMsgId: 'a', role: 'user', kind: 'text', text: '中午吃了米饭二两', online: true });
    const msgA = (await db.all<{ id: string }>('SELECT id FROM messages'))[0]!.id;
    await executeTool(db, base({ clientMsgId: 'a', messageId: msgA, args: { items: [{ name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] }], meal_type: 'lunch', note: '中午吃了米饭二两' } }));

    await ingest(db, { conversationId: 'conv', clientMsgId: 'b', role: 'user', kind: 'text', text: '中午吃了米饭二两', online: true });
    const msgB = (await db.all<{ id: string }>('SELECT id FROM messages ORDER BY created_at DESC LIMIT 1'))[0]!.id;
    const suspect = await executeTool(db, base({ clientMsgId: 'b', messageId: msgB, args: { items: [{ name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] }], meal_type: 'lunch', note: '中午吃了米饭二两' }, callIndex: 1 }));
    expect(suspect.ok).toBe(true);
    expect(suspect.code).toBe('suspected_duplicate');
    expect(suspect.needsConfirm).toBe(true);
    expect(await db.all('SELECT * FROM meal_records')).toHaveLength(1);

    // 真实两顿相同内容但不同餐次：不误杀
    const dinner = await executeTool(db, base({ clientMsgId: 'c', messageId: msgB, args: { items: [{ name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] }], meal_type: 'dinner', note: '晚上也吃了米饭二两' }, callIndex: 2 }));
    expect(dinner.ok).toBe(true);
    expect(dinner.code).not.toBe('suspected_duplicate');
    expect(await db.all('SELECT * FROM meal_records')).toHaveLength(2);
    await db.close();
  });

  it('整批同事务：执行中途抛错不留半批', async () => {
    const db = await fresh();
    await createCustomFood(db, { name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3, carb_100: 28, fiber_100: null, sodium_100: null });
    try {
      await withTransaction(db, async () => {
        await executeTool(db, base({}));
        throw new Error('模拟崩溃');
      });
    } catch {
      /* 期望回滚 */
    }
    expect(await db.all('SELECT * FROM meal_records')).toHaveLength(0);
    expect(await db.all('SELECT * FROM meal_items')).toHaveLength(0);
    await db.close();
  });

  it('outbox：恢复联网并发触发多次只生效一次', async () => {
    const db = await fresh();
    for (let i = 0; i < 3; i += 1) {
      await ingest(db, { conversationId: 'conv', clientMsgId: `off-${i}`, role: 'user', kind: 'text', text: '刚吃了个苹果', online: false });
    }
    const parsed: string[] = [];
    const parse = async (item: { clientMsgId: string }) => {
      parsed.push(item.clientMsgId);
    };
    for (let i = 0; i < 5; i += 1) {
      await processOutbox(db, parse, new Date(Date.now() + i * 1000));
    }
    const rows = await db.all('SELECT * FROM outbox WHERE status = \'done\'');
    expect(rows).toHaveLength(3);
    // done 条目不会被重复处理，每个 client_msg_id 恰一次
    expect(new Set(parsed).size).toBe(3);
    expect([...parsed].sort()).toEqual(['off-0', 'off-1', 'off-2']);

    const context = await buildContext(db, 'conv', new Date().toISOString().slice(0, 10));
    expect(context.messages).toHaveLength(3);
    await db.close();
  });
});
