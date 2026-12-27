import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

/**
 * 种子注入：从仓外把 seed.json 拷进 src/generated/（.gitignore 拦截）。
 * 没有仓外文件时写一个空数组，app 仍能跑（靠自建食物），并在「我的」里显示 0 条。
 */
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

// 构建后（--dist）：把 public/seed.json 拷进 dist，vite 的 publicDir 在 build 时是关闭的
if (process.argv.includes('--dist')) {
  copyFileSync(target, 'dist/seed.json');
  console.log('[embed-seed] 已写入 dist/seed.json');
}
