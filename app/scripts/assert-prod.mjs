import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';


const dist = 'dist';
const forbidden = [
  '__nutriDb',
  'sk-or-v1-',
  /sk-[A-Za-z0-9]{16,}/,
  /(?:api[_-]?key|secret|token|passwd)\s*[:=]\s*['"][^'"]{8,}['"]/i,
];
const suspicious = [/\/\/# sourceMappingURL=/, /[A-Za-z]:\\/, /\/[a-z]\/(?:nutrition|hermes|Users)\//];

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
      const hit = typeof needle === 'string' ? text.includes(needle) : needle.test(text);
      if (hit) {
        console.error(`[assert-prod] ${path} 含禁止内容：${needle}`);
        failed += 1;
      }
    }
    for (const pattern of suspicious) {
      if (pattern.test(text)) {
        console.error(`[assert-prod] ${path} 含可疑内容（${pattern}）：源码映射或本机绝对路径不该进包`);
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
