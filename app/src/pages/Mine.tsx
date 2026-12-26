import { useState } from 'preact/hooks';
import { getDb, refresh, state } from '../state/app';
import { navigate } from '../router';
import { decryptBackup, dumpTables, encryptBackup, restoreTables, type BackupEnvelope } from '../backup/backup';
import { useObservable } from '../state/observable';

const ITEMS = [
  { label: '档案与目标', todo: '待 M1 补充' },
  { label: '自建食物与归档', todo: '已可用（记一餐页）' },
  { label: 'AI 识别设置', todo: '待 Keystore' },
  { label: '从 OpenNutriTracker 导入', todo: 'v1.1' },
];

export function Mine() {
  const s = useObservable(state);
  const [passphrase, setPassphrase] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const exportBackup = async (): Promise<void> => {
    try {
      const db = getDb();
      const dump = await dumpTables(db);
      const envelope = await encryptBackup({ app: 'nutriledger', created_at: new Date().toISOString(), tables: dump }, passphrase);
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
      const payload = (await decryptBackup(envelope, passphrase)) as { tables?: Record<string, Record<string, unknown>[]> };
      if (!payload.tables) throw new Error('备份内容不完整');
      const count = await restoreTables(getDb(), payload.tables);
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
        <button class="entry" type="button" onClick={() => navigate('selfcheck')}>
          <span class="list">数据自检（真机验收）</span>
          <span class="cap">打开 →</span>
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
