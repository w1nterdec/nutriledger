import { useEffect, useState } from 'preact/hooks';
import { deleteAllData, getDb, refresh, state } from '../state/app';
import { navigate } from '../router';
import {
  buildManifest,
  decryptBackup,
  findAiSettingsRows,
  dumpTables,
  encryptBackup,
  restoreTables,
  validatePayload,
  type BackupEnvelope,
} from '../backup/backup';
import { SCHEMA_VERSION } from '../db/schema';
import { APP_VERSION } from '../version';
import { useObservable } from '../state/observable';

const ITEMS = [
  { label: '档案与目标', todo: '待 M1 补充' },
  { label: '自建食物与归档', todo: '已可用（记一餐页）' },

  { label: '从 OpenNutriTracker 导入', todo: 'v1.1' },
];

export function Mine() {
  const s = useObservable(state);
  const [passphrase, setPassphrase] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(0);
  const [aiHidden, setAiHidden] = useState(() => {
    try {
      return localStorage.getItem('nutriledger:ai-hidden') === '1';
    } catch {
      return false;
    }
  });
  const [status, setStatus] = useState<string | null>(null);
  const [library, setLibrary] = useState<{ total: number; custom: number; seedVersion: string | null } | null>(null);

  useEffect(() => {
    void (async () => {
      const db = getDb();
      const rows = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM foods WHERE archived = 0');
      const custom = await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM foods WHERE archived = 0 AND source = 'custom'");
      const version = await db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'seed.version'");
      setLibrary({ total: rows[0]?.n ?? 0, custom: custom[0]?.n ?? 0, seedVersion: version[0]?.value ?? null });
    })();
  }, [s.entries]);

  useEffect(() => {
    void (async () => {
      const db = getDb();
      const rows = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM foods WHERE archived = 0');
      const custom = await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM foods WHERE archived = 0 AND source = 'custom'");
      const version = await db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'seed.version'");
      setLibrary({ total: rows[0]?.n ?? 0, custom: custom[0]?.n ?? 0, seedVersion: version[0]?.value ?? null });
    })();
  }, [s.entries]);

  const exportBackup = async (): Promise<void> => {
    try {
      const db = getDb();
      const dump = await dumpTables(db);
      const manifest = await buildManifest(db, APP_VERSION);
      const envelope = await encryptBackup({ manifest, tables: dump }, passphrase);
      const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nutriledger-${new Date().toISOString().slice(0, 10)}.nutribak`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus('已导出加密备份。口令不要和备份放在一起。');
    } catch (error) {
      setStatus(`导出失败：${(error as Error).message}`);
    }
  };

  const importBackup = async (file: File): Promise<void> => {
    try {
      const text = await file.text();
      const envelope = JSON.parse(text) as BackupEnvelope;
      const raw = await decryptBackup(envelope, passphrase);
      const seedRow = await getDb().all<{ value: string }>("SELECT value FROM settings WHERE key = 'seed.version'");
      const checked = validatePayload(raw, { schemaVersion: SCHEMA_VERSION, seedVersion: seedRow[0]?.value ?? null });
      if (!checked.ok) {
        setStatus(`导入被拒绝：${checked.reason}`);
        return;
      }
      const payload = { tables: checked.tables };
      const aiKeys = findAiSettingsRows(checked.tables);
      const warnings = [...checked.warnings];
      if (aiKeys.length > 0) {
        warnings.push(`备份里的 AI 配置不会导入（${aiKeys.join('、')}），导入后需在 AI 设置里重新填写并同意`);
      }
      if (warnings.length > 0) setStatus(warnings.join('；'));
      if (!payload.tables) throw new Error('备份内容不完整');
      const count = await restoreTables(getDb(), payload.tables, {
        schemaGap: checked.manifest.schemaVersion < SCHEMA_VERSION,
      });
      await refresh();
      setStatus(`已恢复 ${count} 行（整库替换）。`);
    } catch (error) {
      setStatus(`导入失败：${(error as Error).message}`);
    }
  };

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">设置</div>
          <h1 class="title">我的</h1>
        </div>
      </div>
      <div class="rule" />

      <div class="entry-list">
        {ITEMS.map((item) => (
          <div class="entry" key={item.label}>
            <span class="list">{item.label}</span>
            <span class="cap">{item.todo}</span>
          </div>
        ))}
        {library ? (
          <div class="entry">
            <span class="list">本地食物库</span>
            <span class="cap">
              {library.total} 条（自建 {library.custom}）
              {library.seedVersion ? ` · 种子 ${library.seedVersion.slice(0, 8)}` : ' · 无种子版本'}
            </span>
          </div>
        ) : null}
        <button class="entry" type="button" onClick={() => navigate('selfcheck')}>
          <span class="list">数据自检</span>
          <span class="cap">打开 →</span>
        </button>
        <button class="entry" type="button" onClick={() => navigate('aisetup')}>
          <span class="list">AI 识别设置</span>
          <span class="cap">Key 存 KeyStore →</span>
        </button>
        <button class="entry" type="button" onClick={() => navigate('privacy')}>
          <span class="list">数据去向</span>
          <span class="cap">逐项写清 →</span>
        </button>
        <div class="entry">
          <span class="list">隐藏 AI 识别入口</span>
          <label class="cap" style="display:flex;align-items:center;gap:var(--sp-2)">
            <input
              type="checkbox"
              checked={aiHidden}
              onChange={(e) => {
                const next = (e.currentTarget as HTMLInputElement).checked;
                setAiHidden(next);
                try {
                  localStorage.setItem('nutriledger:ai-hidden', next ? '1' : '0');
                } catch {
                  // 存不了不影响当前会话
                }
              }}
            />
            {aiHidden ? '已隐藏' : '显示中'}
          </label>
        </div>
        <button
          class="entry"
          type="button"
          style="color:var(--clay)"
          onClick={async () => {
            if (confirmDelete === 0) {
              setConfirmDelete(Date.now());
              setStatus('再点一次确认删除全部数据与 AI Key（不可撤销）');
              return;
            }
            if (Date.now() - confirmDelete > 8000) {
              setConfirmDelete(0);
              setStatus('确认超时，已取消');
              return;
            }
            setConfirmDelete(0);
            await deleteAllData();
            setStatus('全部数据已删除');
          }}
        >
          <span class="list" style="color:var(--clay)">
            删除全部数据
          </span>
          <span class="cap">{confirmDelete ? '再点一次确认' : '双确认'}</span>
        </button>
      </div>

      <div class="sec">
        <h2>备份</h2>
        <span>加密 · 整库替换恢复</span>
      </div>
      <div class="card">
        <label class="cap">
          备份口令（至少 8 位，不保存）
          <input
            class="search-input"
            style="margin:var(--sp-2) 0 0"
            type="password"
            value={passphrase}
            onInput={(e) => setPassphrase((e.currentTarget as HTMLInputElement).value)}
          />
        </label>
        <div style="display:flex;gap:var(--sp-2);margin-top:var(--sp-3)">
          <button class="btn" type="button" disabled={passphrase.length < 8} onClick={() => void exportBackup()}>
            导出加密备份
          </button>
          <label class="btn ghost" style="cursor:pointer">
            导入备份
            <input
              type="file"
              accept=".nutribak,application/json"
              style="display:none"
              onChange={(e) => {
                const file = (e.currentTarget as HTMLInputElement).files?.[0];
                if (file) void importBackup(file);
              }}
            />
          </label>
        </div>
        {status ? <p class="note">{status}</p> : null}
        <p class="cap" style="margin-top:var(--sp-3)">
          导入是「整库替换」：会覆盖当前全部日记与自建食物，导入前请先导出一份。
        </p>
      </div>

      <p class="note">
        日记默认只存本机；开启拍照识别后，仅处理后的照片会发往你自己配置的 AI 服务。无遥测、无崩溃上报。
        {s.status !== 'ready' ? '（当前非真机环境，备份不可用）' : ''}
      </p>
    </div>
  );
}
