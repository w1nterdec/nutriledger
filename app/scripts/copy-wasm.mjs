import { mkdirSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Web 预览/自动化才需要 sql.js 的 wasm：只拷进 public/（dev 服务器直接给），不进 APK。 */
function findDist() {
  const direct = resolve('node_modules/sql.js/dist');
  if (existsSync(join(direct, 'sql-wasm.wasm'))) return direct;

  const store = resolve('node_modules/.pnpm');
  if (!existsSync(store)) return null;
  for (const entry of readdirSync(store)) {
    if (!entry.startsWith('sql.js@')) continue;
    const candidate = join(store, entry, 'node_modules/sql.js/dist');
    if (existsSync(join(candidate, 'sql-wasm.wasm'))) return candidate;
  }
  return null;
}

export function copyWasm() {
  const dist = findDist();
  if (!dist) {
    console.error('[copy-wasm] 找不到 sql.js 的 wasm，跳过（原生构建不需要它）');
    return;
  }
  const target = resolve('public/assets');
  mkdirSync(target, { recursive: true });
  for (const name of ['sql-wasm.wasm', 'sql-wasm-browser.wasm']) {
    const source = join(dist, name);
    if (!existsSync(source)) continue;
    mkdirSync(dirname(resolve(target, name)), { recursive: true });
    copyFileSync(source, resolve(target, name));
    console.log(`[copy-wasm] ${name} → public/assets（Web 预览用，不进 APK）`);
  }
}

copyWasm();
