/**
 * 仓内种子完整性校验：条数、必填字段、逐条出处。
 * verify 的一环；改坏任意一条直接失败（P1-6）。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const seedPath = resolve(here, '../seed/seed.json');
const rows = JSON.parse(readFileSync(seedPath, 'utf8'));

const EXPECTED = 150;
const REQUIRED = [
  'id', 'name', 'category', 'source', 'source_ref',
  'kcal_100', 'protein_100', 'fat_100', 'carb_100',
];
const SOURCES = new Set(['usda', 'recipe']);

let failed = 0;
const fail = (message) => {
  console.error(`[check-seed] ${message}`);
  failed += 1;
};

if (!Array.isArray(rows)) fail('种子不是数组');
if (rows.length !== EXPECTED) fail(`条数应为 ${EXPECTED}，实际 ${rows.length}`);

const seen = new Set();
for (const row of rows) {
  for (const key of REQUIRED) {
    if (row[key] === undefined || row[key] === null || row[key] === '') fail(`${row.id ?? '?'} 缺 ${key}`);
  }
  if (!SOURCES.has(row.source)) fail(`${row.id} 来源不在白名单：${row.source}`);
  if (typeof row.source_ref !== 'string' || !row.source_ref.startsWith(row.source === 'usda' ? 'usda:' : 'recipe:')) {
    fail(`${row.id} 出处不可追溯：${row.source_ref}`);
  }
  if (seen.has(row.id)) fail(`重复 id：${row.id}`);
  seen.add(row.id);
}

if (failed > 0) {
  console.error(`[check-seed] 失败 ${failed} 项`);
  process.exit(1);
}
console.log(`[check-seed] ${rows.length} 条全部通过（含逐条出处）`);
