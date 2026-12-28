import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
// 仓内自带：150 条隐形校准锚（可再分发来源 + 逐条出处），verify/CI 只读它
const bundled = resolve(here, '../seed/seed.json');
const source = process.env.SEED_JSON ?? bundled;
const target = 'public/seed.json';

mkdirSync('public', { recursive: true });

if (source && existsSync(source)) {
  const text = readFileSync(source, 'utf8');
  const parsed = JSON.parse(text);
  // 兼容三种来源：裸数组（build-usda）、{version, rows}、{schema_version, foods}（build.ts）
  const rows = Array.isArray(parsed)
    ? parsed
    : (parsed.rows ?? parsed.foods ?? []);
  const version = createHash('sha256').update(text).digest('hex').slice(0, 16);
  writeFileSync(target, JSON.stringify({ version, rows }), 'utf8');
  console.log(`[embed-seed] 注入 ${rows.length} 条，version=${version} ← ${source}`);
} else {
  console.error(`[embed-seed] 找不到种子文件：${source}`);
  process.exit(1);
}

if (process.argv.includes('--dist')) {
  copyFileSync(target, 'dist/seed.json');
  console.log('[embed-seed] 已写入 dist/seed.json');
}
