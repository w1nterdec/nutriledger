import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';


const source = process.env.SEED_JSON ?? '';
const target = 'public/seed.json';

mkdirSync('public', { recursive: true });

const requireSeed = process.argv.includes('--require-seed');

if (source && existsSync(source)) {
  const text = readFileSync(source, 'utf8');
  const parsed = JSON.parse(text);
  // 兼容三种来源：裸数组（build-usda）、{version, rows}、{schema_version, foods}（build.ts）
  const rows = Array.isArray(parsed)
    ? parsed
    : (parsed.rows ?? parsed.foods ?? []);
  const version = createHash('sha256').update(text).digest('hex').slice(0, 16);
  writeFileSync(target, JSON.stringify({ version, rows }), 'utf8');
  console.log(`[embed-seed] 注入 ${rows.length} 条，version=${version} → ${target}`);
} else {
  if (requireSeed) {
    console.error('[embed-seed] 发布构建必须有 SEED_JSON（仓外种子文件），否则拒绝打包');
    process.exit(1);
  }
  console.error('[embed-seed] 警告：没有 SEED_JSON，本包带 0 条种子食物，只能用自建食物');
  writeFileSync(target, JSON.stringify({ version: 'empty', rows: [] }), 'utf8');
}


if (process.argv.includes('--dist')) {
  copyFileSync(target, 'dist/seed.json');
  console.log('[embed-seed] 已写入 dist/seed.json');
}
