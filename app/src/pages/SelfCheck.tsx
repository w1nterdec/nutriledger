import { useEffect, useState } from 'preact/hooks';
import { Capacitor } from '@capacitor/core';
import { runSelfCheck, type CheckStep, type SelfCheckDeps } from '../db/selfcheck';
import { navigate } from '../router';

async function clearWebStorage(): Promise<void> {
  try {
    window.localStorage.clear();
    window.sessionStorage.clear();
  } catch {
    // 忽略：清不掉不影响结论
  }
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  }
}

function makeDeps(): { deps: SelfCheckDeps; native: boolean } {
  const native = Capacitor.isNativePlatform();
  const deps: SelfCheckDeps = {
    open: async (options) => {
      if (!native) {
        // 浏览器里没有原生 SQLite；内存替身只在测试里用，不进应用包
        throw new Error('浏览器环境没有原生 SQLite，自检结果只能在真机上作数');
      }
      // 动态引入：SQLite 插件只在自检页加载，不进首屏包
      const { openDeviceDb } = await import('../db/capDb');
      return openDeviceDb(options);
    },
    clearWebStorage,
  };
  return { deps, native };
}

const MARK: Record<CheckStep['status'], string> = { pass: '✓', fail: '×', info: '·' };

export function SelfCheck() {
  const [{ deps, native }] = useState(makeDeps);
  const [steps, setSteps] = useState<CheckStep[]>([]);
  const [running, setRunning] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setRunning(true);
    void runSelfCheck(deps, {
      database: 'nutriledger',
      encrypted: passphrase.length > 0,
      ...(passphrase.length > 0 ? { passphrase } : {}),
    })
      .then((result) => {
        if (!cancelled) setSteps(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSteps([{ id: 'fatal', label: '自检中断', status: 'fail', detail: String(error) }]);
        }
      })
      .finally(() => {
        if (!cancelled) setRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [deps, passphrase, runId]);

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">真机验收 · 数据层</div>
          <h1 class="title">数据自检</h1>
        </div>
        <button class="cap" type="button" onClick={() => navigate('mine')}>
          返回
        </button>
      </div>
      <div class="rule" />

      <p class="note">
        {native
          ? '本机跑的是原生 SQLite：下面每项都直接读写数据库。'
          : '浏览器里没有原生 SQLite，这一页只会报「打开失败」——真机结果才算数。'}
      </p>

      <div class="search-input" style="margin-top:var(--sp-3)">
        <input
          type="text"
          value={passphrase}
          placeholder="可选：临时加密口令（仅本次自检用，不保存）"
          aria-label="临时加密口令"
          onInput={(e) => setPassphrase((e.currentTarget as HTMLInputElement).value)}
        />
      </div>

      <div class="sec">
        <h2>结果</h2>
        <span>{running ? '运行中…' : `${steps.filter((s) => s.status === 'fail').length} 项未通过`}</span>
      </div>

      <div>
        {steps.map((step) => (
          <div class="meal" key={step.id} style="align-items:flex-start">
            <time aria-hidden="true">{MARK[step.status]}</time>
            <div class="body">
              <div class="n" style={step.status === 'fail' ? 'color:var(--clay)' : undefined}>
                {step.label}
              </div>
              <div class="d">{step.detail}</div>
            </div>
          </div>
        ))}
        {steps.length === 0 && !running ? <p class="empty">还没有结果。</p> : null}
      </div>

      <div style="margin-top:var(--sp-5);display:grid;gap:var(--sp-2)">
        <button class="btn" type="button" disabled={running} onClick={() => setRunId((v) => v + 1)}>
          {running ? '运行中…' : '再跑一次'}
        </button>
      </div>

      <p class="note">
        加密项的真机确认（库文件用普通 sqlite3 打不开）要在电脑侧做：
        <code>adb shell run-as com.local.nutrition ls databases/</code> 取库文件后用 sqlite3 打开，应报 not a database。
      </p>
    </div>
  );
}
