import { useEffect, useState } from 'preact/hooks';
import { Capacitor } from '@capacitor/core';
import { getDb } from '../state/app';
import { createKeyStore } from '../ai/keyStore';
import {
  consentValid,
  loadAiSettings,
  saveAiSettings,
  validateEndpoint,
  type AiSettings,
} from '../ai/config';
import { PRESETS } from '../ai/openaiCompat';
import { navigate } from '../router';

export function AiSetup() {
  const store = createKeyStore();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [keyMask, setKeyMask] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        setSettings(await loadAiSettings(getDb()));
      } catch {
        setSettings(null);
      }
      const key = await store.read();
      setKeyMask(key ? `${key.slice(0, 4)}••••${key.slice(-4)}` : null);
    })();
  }, []);

  if (!settings) {
    return (
      <div class="page">
        <div class="title-row">
          <div>
            <div class="eyebrow">AI 识别</div>
            <h1 class="title">设置</h1>
          </div>
        </div>
        <div class="rule" />
        <p class="note">数据层还没就绪，稍后再来。</p>
      </div>
    );
  }

  const endpointCheck = settings.endpoint ? validateEndpoint(settings.endpoint) : { ok: false, reason: '还没填端点' };
  const host = settings.endpoint && endpointCheck.ok ? new URL(settings.endpoint).host : '—';
  const consented = consentValid(settings);

  const persist = async (patch: Partial<AiSettings>): Promise<void> => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await saveAiSettings(getDb(), next);
  };

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">拍照识别 · 可选</div>
          <h1 class="title">AI 设置</h1>
        </div>
        <button class="cap" type="button" onClick={() => navigate('mine')}>
          返回
        </button>
      </div>
      <div class="rule" />

      <p class="note">
        AI 只负责认菜名与克数区间，营养数字永远由本地库算。不开也能用：手动搜索/自建/常吃都不依赖它。
      </p>

      <div class="sec">
        <h2>通道</h2>
        <span>{Capacitor.isNativePlatform() ? 'Key 存 KeyStore' : '浏览器只放内存'}</span>
      </div>
      <div style="display:flex;gap:var(--sp-1);flex-wrap:wrap">
        {PRESETS.map((preset) => (
          <button
            class="add-meal"
            type="button"
            key={preset.id}
            style={settings.provider === preset.id ? 'background:var(--green);color:var(--card)' : ''}
            onClick={() =>
              void persist({
                provider: preset.id,
                endpoint: preset.endpoint,
                model: preset.model,
                consentedHost: null,
                consentedModel: null,
              })
            }
          >
            {preset.label}
          </button>
        ))}
      </div>

      <label class="cap" style="display:block;margin-top:var(--sp-3)">
        端点（https）
        <input
          class="search-input"
          style="margin:var(--sp-1) 0 0"
          value={settings.endpoint}
          placeholder="https://主机/v1/chat/completions"
          onInput={(e) => void persist({ endpoint: (e.currentTarget as HTMLInputElement).value })}
        />
      </label>
      {endpointCheck.ok ? null : <p class="cap" style="color:var(--clay)">{endpointCheck.reason}</p>}

      <label class="cap" style="display:block;margin-top:var(--sp-2)">
        模型 ID
        <input
          class="search-input"
          style="margin:var(--sp-1) 0 0"
          value={settings.model}
          placeholder="例如 gpt-4o-mini / qwen-vl-plus"
          onInput={(e) => void persist({ model: (e.currentTarget as HTMLInputElement).value })}
        />
      </label>

      <label class="cap" style="display:block;margin-top:var(--sp-2)">
        API Key{keyMask ? `（已保存 ${keyMask}）` : '（未设置）'}
        <input
          class="search-input"
          style="margin:var(--sp-1) 0 0"
          type="password"
          value={keyInput}
          placeholder="只写进 KeyStore，不回显"
          onInput={(e) => setKeyInput((e.currentTarget as HTMLInputElement).value)}
        />
      </label>
      <div style="display:flex;gap:var(--sp-2);margin-top:var(--sp-2)">
        <button
          class="btn"
          type="button"
          disabled={busy || keyInput.trim().length < 8}
          onClick={async () => {
            setBusy(true);
            try {
              await store.write(keyInput.trim());
              setKeyMask(`${keyInput.trim().slice(0, 4)}••••${keyInput.trim().slice(-4)}`);
              setKeyInput('');
              setStatus('Key 已保存。');
            } catch (error) {
              setStatus(`保存失败：${(error as Error).message}`);
            } finally {
              setBusy(false);
            }
          }}
        >
          保存 Key
        </button>
        <button
          class="btn ghost"
          type="button"
          onClick={async () => {
            await store.clear();
            setKeyMask(null);
            setStatus('Key 已删除。');
          }}
        >
          删除 Key
        </button>
      </div>

      <div class="sec">
        <h2>同意</h2>
        <span>{consented ? '已同意当前主机与模型' : '未同意'}</span>
      </div>
      <div class="card">
        <p class="cap" style="margin:0">
          开启后，拍照识别时会把<strong>处理后的照片</strong>（已剥离 EXIF、不含定位）发往
          <b> {host} </b>
          的 {settings.model || '未填模型'}。不发日记、不发食物库、不发 Key。
        </p>
        <div style="display:flex;gap:var(--sp-2);margin-top:var(--sp-3)">
          <button
            class="btn"
            type="button"
            disabled={!endpointCheck.ok || !settings.model}
            onClick={() =>
              void persist({ consentedHost: host === '—' ? null : host, consentedModel: settings.model })
            }
          >
            我同意，允许发送照片
          </button>
          <button
            class="btn ghost"
            type="button"
            onClick={() => void persist({ consentedHost: null, consentedModel: null })}
          >
            撤销同意
          </button>
        </div>
      </div>

      {status ? <p class="cap" style="margin-top:var(--sp-3)">{status}</p> : null}

      <div style="margin-top:var(--sp-5)">
        <button class="btn" type="button" onClick={() => navigate('photo')}>
          去拍照识别
        </button>
      </div>
    </div>
  );
}
