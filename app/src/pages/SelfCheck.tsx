import { useEffect, useState } from 'preact/hooks';
import { Capacitor } from '@capacitor/core';
import { runSelfCheck, type CheckStep, type SelfCheckDeps } from '../db/selfcheck';
import { navigate } from '../router';

/** 自检用独立库名：绝不碰主库，也不清任何 WebView 存储 */
const SELFCHECK_DB = 'nutriledger-selfcheck';

function makeDeps(): { deps: SelfCheckDeps; native: boolean } {
  const native = Capacitor.isNativePlatform();
  const deps: SelfCheckDeps = {
    open: async (options) => {
      const { openDeviceDb, openWebDb } = await import('../db/capDb');
      if (native) return openDeviceDb(options);
      return openWebDb(options);
    },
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
    if (runId === 0) return;
    let cancelled = false;
    setRunning(true);
    void runSelfCheck(deps, {
      database: SELFCHECK_DB,
      encrypted: passphrase.length > 0,
      ...(passphrase.length > 0 ? { passphrase } : {}),
    })
      .then((result) => {
        if (!cancelled) setSteps(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) setSteps([{ id: 'fatal', label: '自检中断', status: 'fail', detail: String(error) }]);
      })
      .finally(() => {
        if (!cancelled) setRunning(false);
      });
    return () => {
      cancelled = true;
    };
    // 只按「跑一次」触发：改口令不逐字重跑
  }, [deps, runId]);

  const failed = steps.filter((s) => s.status === 'fail').length;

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
          ? '用独立自检库跑，不碰你的日记数据，也不清任何缓存。'
          : '浏览器里跑的是 sql.js 预览库，真机结果才算数。'}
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
        <span aria-live="polite">{running ? '运行中…' : steps.length === 0 ? '还没跑' : `${failed} 项未通过`}</span>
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
        {steps.length === 0 && !running ? <p class="empty">点下面的按钮开始。</p> : null}
      </div>

      <div style="margin-top:var(--sp-5);display:grid;gap:var(--sp-2)">
        <button class="btn" type="button" disabled={running} onClick={() => setRunId((v) => v + 1)}>
          {running ? '运行中…' : '跑一次自检'}
        </button>
      </div>

      <p class="note">
        加密项的真机确认（库文件用普通 sqlite3 打不开）要在电脑侧做：
        <code>adb shell run-as com.w1nterdec.nutriledger ls databases/</code> 取库文件后用 sqlite3 打开，应报 not a database。
      </p>
    </div>
  );
}
