import { useEffect, useState } from 'preact/hooks';
import { Capacitor } from '@capacitor/core';
import type { Db } from '../db/port';
import { deleteAllData, usageSummary, type UsageSummary } from '../agent/store';
import { buildManifest, dumpTables, encryptBackup } from '../backup/backup';
import { createKeyStore } from '../ai/keyStore';
import { APP_VERSION } from '../version';
import { addDays, localDate } from '../domain/dates';

type DeleteReceipt = Awaited<ReturnType<typeof deleteAllData>>;

interface UsageStats {
  records: number;
  items: number;
  attachments: number;
  bytes: number | null;
  calls: number;
  promptTokens: number;
  completionTokens: number;
}

const DELETE_PHRASE = 'DELETE_ALL';

const STYLE = `
.dp{display:flex;flex-direction:column;gap:14px}
.dp__grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;margin:0}
.dp__cell{display:flex;flex-direction:column;gap:2px;border-bottom:1px solid var(--line);padding-bottom:8px}
.dp__cell dt{font-size:12px;color:var(--faint)}
.dp__cell dd{margin:0;font-size:17px;font-weight:650;font-variant-numeric:tabular-nums}
.dp__hint{font-size:12.5px;color:var(--muted);margin:0;line-height:1.6}
.dp__warn{font-size:12.5px;color:var(--clay);margin:6px 0 0;line-height:1.6}
.dp__ok{font-size:13px;color:var(--green);margin:0;line-height:1.6}
.dp__label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--muted)}
.dp__check{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--ink)}
`;

/** 近 7 天（含今天）模型调用与 token 汇总；byDay 的键是本地日 YYYY-MM-DD */
export function last7DaysUsage(summary: UsageSummary): { calls: number; promptTokens: number; completionTokens: number } {
  const cutoff = addDays(localDate(new Date()), -6);
  let calls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  for (const [day, bucket] of Object.entries(summary.byDay)) {
    if (day < cutoff) continue;
    calls += bucket.calls;
    promptTokens += bucket.promptTokens;
    completionTokens += bucket.completionTokens;
  }
  return { calls, promptTokens, completionTokens };
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function countRows(db: Db, table: string): Promise<number> {
  const rows = await db.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
  const value = Number(rows[0]?.n ?? 0);
  return Number.isFinite(value) ? value : 0;
}

/** 存储占用：优先本地库页统计；适配器不暴露 PRAGMA 时按备份体积估算 */
async function readStorageBytes(db: Db): Promise<number | null> {
  try {
    const pages = Number(await db.scalar('PRAGMA page_count'));
    const size = Number(await db.scalar('PRAGMA page_size'));
    if (Number.isFinite(pages) && Number.isFinite(size) && pages > 0) return pages * size;
  } catch {
    // 某些适配器不暴露 PRAGMA，走估算
  }
  try {
    const dump = await dumpTables(db);
    return new TextEncoder().encode(JSON.stringify(dump)).length;
  } catch {
    return null;
  }
}

async function readUsage(db: Db): Promise<UsageStats> {
  const [summary, records, items, attachments, bytes] = await Promise.all([
    usageSummary(db),
    countRows(db, 'meal_records'),
    countRows(db, 'meal_items'),
    countRows(db, 'attachments'),
    readStorageBytes(db),
  ]);
  return { records, items, attachments, bytes, ...last7DaysUsage(summary) };
}

/**
 * 数据与隐私面板（我的 → 数据与隐私）。
 * 所有数字来自本地库与 usageSummary；导出走加密备份，删除走双确认 deleteAllData，
 * 清 Key 走 KeyStore.clear，全部真实调用，无 mock。
 */
export function DataPanel({ db, onBack }: { db: Db; onBack: () => void }) {
  const [usage, setUsage] = useState<UsageStats | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = async (): Promise<void> => {
    try {
      setUsage(await readUsage(db));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    void reload();
  }, [db]);

  // 导出备份
  const [agreeExport, setAgreeExport] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [passphraseAgain, setPassphraseAgain] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const passphraseOk = passphrase.length >= 8 && passphrase === passphraseAgain;
  const canExport = agreeExport && passphraseOk && !exporting;

  const doExport = async (): Promise<void> => {
    if (!canExport) return;
    setExporting(true);
    setExportNote(null);
    try {
      const manifest = await buildManifest(db, APP_VERSION);
      const tables = await dumpTables(db, { includeAiSettings: false });
      const envelope = await encryptBackup({ manifest, tables }, passphrase);
      const json = JSON.stringify(envelope);
      const bytes = new TextEncoder().encode(json).length;
      const name = `nutrition-backup-${localDate(new Date())}.nutribak`;
      if (Capacitor.isNativePlatform()) {
        setExportNote(
          `已生成 ${name}（${formatBytes(bytes)}），在本机应用内；当前版本未接文件系统，暂不能另存为文件。不含模型 key。`,
        );
      } else {
        const blob = new Blob([json], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        setExportNote(
          `已生成 ${name}（${formatBytes(bytes)}），保存到浏览器下载位置。不含模型 key，请自己保管好密码。`,
        );
      }
    } catch (error) {
      setExportNote(`导出失败：${error instanceof Error ? error.message : String(error)}。现库未改动，可重试。`);
    } finally {
      setExporting(false);
      setPassphrase('');
      setPassphraseAgain('');
    }
  };

  // 删除全部：第一重说明范围，第二重逐字 DELETE_ALL + 凭据单独确认
  const [deleteStage, setDeleteStage] = useState<'explain' | 'confirm'>('explain');
  const [deletePhrase, setDeletePhrase] = useState('');
  const [credentialsConfirmed, setCredentialsConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [receipt, setReceipt] = useState<DeleteReceipt | null>(null);
  const [receiptWithCredentials, setReceiptWithCredentials] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const canDelete = deletePhrase === DELETE_PHRASE && !deleting;

  const doDelete = async (): Promise<void> => {
    if (!canDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteAllData(db, { confirmPhrase: DELETE_PHRASE, credentialsConfirmed });
      setReceipt(result);
      setReceiptWithCredentials(credentialsConfirmed);
      setDeletePhrase('');
      setCredentialsConfirmed(false);
      setDeleteStage('explain');
      await reload();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : String(error));
    } finally {
      setDeleting(false);
    }
  };

  // 清除本机 Key
  const [keyNote, setKeyNote] = useState<string | null>(null);
  const [clearingKey, setClearingKey] = useState(false);

  const clearKey = async (): Promise<void> => {
    setClearingKey(true);
    try {
      const store = createKeyStore();
      await store.clear();
      setKeyNote((await store.read()) === null ? '本机 Key 已清除。' : '清除未成功，请重试。');
    } catch (error) {
      setKeyNote(`清除失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setClearingKey(false);
    }
  };

  return (
    <div class="chat__stream dp">
      <style>{STYLE}</style>

      <section class="card">
        <h3 class="card__title">本地用量</h3>
        {loadError ? <p class="dp__warn">读不出来：{loadError}</p> : null}
        {usage ? (
          <dl class="dp__grid">
            <div class="dp__cell"><dt>记录数</dt><dd>{usage.records}</dd></div>
            <div class="dp__cell"><dt>条目数</dt><dd>{usage.items}</dd></div>
            <div class="dp__cell"><dt>附件</dt><dd>{usage.attachments}</dd></div>
            <div class="dp__cell"><dt>存储占用</dt><dd>{formatBytes(usage.bytes)}</dd></div>
            <div class="dp__cell"><dt>近 7 天调用</dt><dd>{usage.calls}</dd></div>
            <div class="dp__cell"><dt>近 7 天 token</dt><dd>{usage.promptTokens + usage.completionTokens}</dd></div>
          </dl>
        ) : (
          <p class="dp__hint">正在统计…</p>
        )}
        <p class="dp__hint">记录数是餐次、条目数是菜；存储占用来自本地库页统计，读不到时按备份体积估算。</p>
      </section>

      <section class="card">
        <h3 class="card__title">导出备份</h3>
        <p class="dp__hint">备份不含模型 key 与端点同意，需自己保管密码；恢复时在本机重新确认。</p>
        <label class="dp__check">
          <input
            type="checkbox"
            checked={agreeExport}
            onChange={(event) => setAgreeExport((event.target as HTMLInputElement).checked)}
          />
          我已确认：备份不含模型 key，密码自己保管
        </label>
        <label class="dp__label">备份密码（至少 8 位）
          <input
            class="composer__input"
            type="password"
            value={passphrase}
            placeholder="至少 8 位"
            onInput={(event) => setPassphrase((event.target as HTMLInputElement).value)}
          />
        </label>
        <label class="dp__label">再输一遍
          <input
            class="composer__input"
            type="password"
            value={passphraseAgain}
            placeholder="再输一遍"
            onInput={(event) => setPassphraseAgain((event.target as HTMLInputElement).value)}
          />
        </label>
        {passphrase.length >= 8 && passphrase !== passphraseAgain ? <p class="dp__warn">两次密码不一致。</p> : null}
        <div class="chips">
          <button type="button" class="chip chip--on" disabled={!canExport} onClick={() => void doExport()}>
            {exporting ? '正在生成…' : '导出 .nutribak'}
          </button>
          <button type="button" class="chip" onClick={onBack}>返回</button>
        </div>
        {exportNote ? <p class="dp__hint">{exportNote}</p> : null}
      </section>

      <section class="card">
        <h3 class="card__title">删除全部</h3>
        {receipt ? (
          <>
            <p class="dp__ok">
              已删除：记录 {receipt.records} 条、条目 {receipt.items} 条、附件 {receipt.attachments} 个、
              计划 {receipt.plans} 份、记忆 {receipt.memory} 条、用量 {receipt.usage} 条、
              待发 {receipt.outbox} 条、设置 {receipt.settingsCleared} 项。
            </p>
            <p class="dp__hint">
              {receiptWithCredentials
                ? '本机 AI Key 与端点同意已一并删除。'
                : '本机 AI Key 未删除（凭据确认未勾选）。'}
            </p>
            <p class="dp__hint">对话原话保留，未随记录删除。</p>
          </>
        ) : null}
        {deleteStage === 'explain' ? (
          <>
            <p class="dp__hint">
              会删除本机本地库里的餐次记录、条目、附件、计划、记忆、模型用量与待发队列；食物库按版本号重建。
            </p>
            <p class="dp__warn">删了不能撤销。建议先导出备份。</p>
            <div class="chips">
              <button type="button" class="chip chip--on" onClick={() => setDeleteStage('confirm')}>我已知晓，继续</button>
              <button type="button" class="chip" onClick={onBack}>返回</button>
            </div>
          </>
        ) : (
          <>
            <p class="dp__hint">
              再确认一次：逐字输入 <b>DELETE_ALL</b>，并决定是否连带删除本机 AI Key 与端点同意。
            </p>
            <label class="dp__label">逐字输入 DELETE_ALL
              <input
                class="composer__input"
                value={deletePhrase}
                placeholder="DELETE_ALL"
                onInput={(event) => setDeletePhrase((event.target as HTMLInputElement).value)}
              />
            </label>
            <label class="dp__check">
              <input
                type="checkbox"
                checked={credentialsConfirmed}
                onChange={(event) => setCredentialsConfirmed((event.target as HTMLInputElement).checked)}
              />
              同时删除本机 AI Key 与端点同意（凭据单独确认）
            </label>
            {deleteError ? <p class="dp__warn">{deleteError}</p> : null}
            <div class="chips">
              <button type="button" class="chip chip--on" disabled={!canDelete} onClick={() => void doDelete()}>
                {deleting ? '正在删除…' : '永久删除全部数据'}
              </button>
              <button
                type="button"
                class="chip"
                onClick={() => {
                  setDeleteStage('explain');
                  setDeletePhrase('');
                  setCredentialsConfirmed(false);
                  setDeleteError(null);
                }}
              >
                取消
              </button>
            </div>
          </>
        )}
      </section>

      <section class="card">
        <h3 class="card__title">清除本机 Key</h3>
        <p class="dp__hint">只删本机保存的 API Key，不动记录。端点与同意仍保留，之后填新 Key 即可用。</p>
        <div class="chips">
          <button type="button" class="chip" disabled={clearingKey} onClick={() => void clearKey()}>
            {clearingKey ? '正在清除…' : '清除本机 Key'}
          </button>
          <button type="button" class="chip" onClick={onBack}>返回</button>
        </div>
        {keyNote ? <p class="dp__hint">{keyNote}</p> : null}
      </section>
    </div>
  );
}
