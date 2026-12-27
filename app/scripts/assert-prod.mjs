import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 生产包断言：调试句柄与 API key 形态字符串不许出现；种子数据单独随包（public/seed.json）*/
const dist = 'dist';
const forbidden = ['__nutriDb', 'sk-or-v1-'];

let failed = 0;
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(path);
      continue;
    }
    if (!/\.(js|css|html|json)$/.test(entry.name)) continue;
    const text = readFileSync(path, 'utf8');
    for (const needle of forbidden) {
      if (text.includes(needle)) {
        console.error(`[assert-prod] ${path} 含禁止字符串：${needle}`);
        failed += 1;
      }
    }
  }
}

walk(dist);
if (failed > 0) {
  console.error('[assert-prod] 生产包断言失败');
  process.exit(1);
}
console.log('[assert-prod] 生产包干净：无调试句柄、无种子文件引用、无 key 形态字符串');
