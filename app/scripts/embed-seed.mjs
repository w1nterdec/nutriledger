import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';


const source = process.env.SEED_JSON ?? '';
const target = 'public/seed.json';

mkdirSync('public', { recursive: true });

if (source && existsSync(source)) {
  const text = readFileSync(source, 'utf8');
  const rows = JSON.parse(text);
  const version = createHash('sha256').update(text).digest('hex').slice(0, 16);
  writeFileSync(target, JSON.stringify({ version, rows }), 'utf8');
  console.log(`[embed-seed] 注入 ${rows.length} 条，version=${version} → ${target}`);
} else {
  writeFileSync(target, JSON.stringify({ version: 'empty', rows: [] }), 'utf8');
  console.log('[embed-seed] 未提供 SEED_JSON，写入空种子库');
}


if (process.argv.includes('--dist')) {
  copyFileSync(target, 'dist/seed.json');
  console.log('[embed-seed] 已写入 dist/seed.json');
}
