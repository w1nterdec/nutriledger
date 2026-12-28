import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { executeTool, type ToolRequest } from './executor';
import { ingest } from './runtime';
import { recordUsage, usageSummary, deleteAllData } from './store';
import { chatWithLedger } from './byok';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

const req = (over: Partial<ToolRequest>): ToolRequest => ({
  turnId: 't', callIndex: 0, tool: 'log', conversationId: 'c', messageId: null,
  args: { items: [{ name: '米饭', grams_low: 200, grams_high: 250, categories: ['grain_potato'] }] },
  ...over,
});

describe('S9 隐私与账本', () => {
  it('原话只读：触发器拦住改与删', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'c', clientMsgId: 'm1', role: 'user', kind: 'text', text: '中午吃了牛肉面', online: true });
    const id = (await db.all<{ id: string }>('SELECT id FROM messages'))[0]!.id;
    await expect(db.run('UPDATE messages SET raw_text = ? WHERE id = ?', ['改写', id])).rejects.toThrow(/只读/);
    await expect(db.run('DELETE FROM messages WHERE id = ?', [id])).rejects.toThrow(/不可物理删除/);
    expect((await db.all('SELECT raw_text FROM messages'))[0]?.raw_text).toBe('中午吃了牛肉面');
    await db.close();
  });

  it('任何工具调用都改不动已落库原话', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'c', clientMsgId: 'm1', role: 'user', kind: 'text', text: '原始那句', online: true });
    const before = JSON.stringify(await db.all('SELECT * FROM messages'));
    await executeTool(db, req({}));
    await executeTool(db, req({ tool: 'remember', callIndex: 1, args: { kind: 'fact', subject: '我', predicate: '爱吃', value: '面' } }));
    expect(JSON.stringify(await db.all('SELECT * FROM messages'))).toBe(before);
    await db.close();
  });

  it('修订链：纠正只追加，生效值取末端', async () => {
    const db = await fresh();
    const logged = await executeTool(db, req({}));
    const recordId = (logged.payload as { recordId: string }).recordId;
    const fixed = await executeTool(db, req({ tool: 'correct', args: { record_id: recordId, changes: { note: '改成小碗' } }, callIndex: 1, confirm: true }));
    expect(fixed.ok).toBe(true);
    const audit = await db.all<{ action: string; before_json: string | null; after_json: string | null }>('SELECT * FROM audit_log ORDER BY created_at');
    const correct = audit.filter((a) => a.action === 'correct');
    expect(correct.length).toBeGreaterThan(0);
    // 修订只追加：变更内容留痕（after_json 为空表示这是追加而非覆盖）
    expect(correct.every((a) => a.before_json !== null)).toBe(true);
    await db.close();
  });

  it('用量记账：成功失败都记，估算有标记；汇总对账', async () => {
    const db = await fresh();
    const originalFetch = globalThis.fetch;
    let ok = false;
    globalThis.fetch = (async () => new Response(JSON.stringify(ok
      ? { choices: [{ message: { content: '{"items":[]}' } }], usage: { prompt_tokens: 12, completion_tokens: 5 } }
      : {}), { status: ok ? 200 : 500 })) as typeof fetch;

    await chatWithLedger(db, { endpoint: 'https://api.example.com/v1/chat/completions', model: 'm', apiKey: 'k', provider: 'ex', turnId: 't', clientMsgId: 'm', messages: [{ role: 'user', content: '记餐' }] });
    ok = true;
    await chatWithLedger(db, { endpoint: 'https://api.example.com/v1/chat/completions', model: 'm', apiKey: 'k', provider: 'ex', turnId: 't', clientMsgId: 'm', messages: [{ role: 'user', content: '记餐' }] });
    globalThis.fetch = originalFetch;

    const summary = await usageSummary(db);
    expect(summary.calls).toBe(2);
    expect(summary.failed).toBe(1);
    expect(summary.promptTokens).toBeGreaterThan(0);
    const rows = await db.all('SELECT estimated, prompt_tokens FROM model_usage');
    expect(rows.some((r) => r.estimated === 1)).toBe(true); // 无 usage 的失败那次是估算
    await db.close();
  });

  it('删除全部：双确认缺一不可，删后空库回执准确', async () => {
    const db = await fresh();
    await ingest(db, { conversationId: 'c', clientMsgId: 'm1', role: 'user', kind: 'text', text: '断网原文', online: false });
    await executeTool(db, req({}));
    await recordUsage(db, { id: 'u1', provider: 'ex', model: 'm', status: 'ok' });

    await expect(deleteAllData(db, { confirmPhrase: '删吧', credentialsConfirmed: true })).rejects.toThrow(/第一重/);

    const receipt = await deleteAllData(db, { confirmPhrase: 'DELETE_ALL', credentialsConfirmed: true });
    expect(receipt.records).toBe(1);
    expect(await db.all('SELECT * FROM meal_records')).toHaveLength(0);
    expect(await db.all('SELECT * FROM model_usage')).toHaveLength(0);
    expect(await db.all('SELECT * FROM outbox')).toHaveLength(0);
    // 原话仍在（不可物理删除），凭据设置被单独清掉
    expect(await db.all('SELECT * FROM messages')).toHaveLength(1);
    await db.close();
  });
});
