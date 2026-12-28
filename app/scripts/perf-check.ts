/** §3.8 性能实测（本机）：写入与查询耗时取中位数/p95，输出原始数值 */
import { openMemoryDb } from '../src/db/memoryDb';
import { migrate } from '../src/db/migrate';
import { createCustomFood } from '../src/db/repo';
import { executeTool } from '../src/agent/executor';
import { itemsOnDate } from '../src/agent/store';
import { coverageOfItems } from '../src/agent/categories';

function stats(values: number[]): { n: number; median: number; p95: number; min: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
  return { n: sorted.length, median: at(0.5), p95: at(0.95), min: sorted[0]!, max: sorted[sorted.length - 1]! };
}

async function main() {
  const db = await openMemoryDb();
  await migrate(db);
  for (let i = 0; i < 40; i += 1) {
    await createCustomFood(db, {
      name: `食材${i}`, category: 'vegetable', kcal_100: 20 + i, protein_100: 1, fat_100: 0.2, carb_100: 4,
      fiber_100: null, sodium_100: null,
    });
  }

  // tool call 写入耗时（log 一餐两项）
  const writes: number[] = [];
  for (let i = 0; i < 60; i += 1) {
    const started = performance.now();
    await executeTool(db, {
      turnId: crypto.randomUUID(), callIndex: 0, tool: 'log', conversationId: 'perf',
      args: { items: [
        { name: '食材1', grams_low: 150, grams_high: 200, categories: ['vegetable'] },
        { name: '食材2', grams_low: 100, grams_high: 150, categories: ['vegetable'] },
      ] },
    });
    writes.push(Math.round((performance.now() - started) * 100) / 100);
  }

  // 今日汇总 / 品类覆盖查询耗时
  const date = new Date().toISOString().slice(0, 10);
  const reads: number[] = [];
  for (let i = 0; i < 200; i += 1) {
    const started = performance.now();
    const items = await itemsOnDate(db, date);
    coverageOfItems(date, items);
    reads.push(Math.round((performance.now() - started) * 100) / 100);
  }

  console.log('[perf] tool_call 写入(ms)', JSON.stringify(stats(writes)));
  console.log('[perf] 今日汇总+品类覆盖(ms)', JSON.stringify(stats(reads)));

  // 迁移耗时
  const fresh = await openMemoryDb();
  const migrated = performance.now();
  await migrate(fresh);
  console.log('[perf] 迁移(空库→v3) ms', Math.round(performance.now() - migrated));

  await db.close();
  await fresh.close();
}

await main();
