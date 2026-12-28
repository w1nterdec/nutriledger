import { getDb } from '../state/app';
import { useState, useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren, RefObject } from 'preact';
import { ingest } from '../agent/runtime';
import { executeTool, type ToolReceipt } from '../agent/executor';
import { localParse } from '../agent/localParse';
import { insertMessage, itemsOnDate, libraryRows, sourceLabel, type LibraryRow } from '../agent/store';
import { CATEGORY_LABEL, coverageOfItems, type Category } from '../agent/categories';
import { nutritionDate, MEAL_LABEL } from '../agent/mealTime';
import { analyzeDay, proposePlan, weekCoverage, DAY_GATE_DEFAULT } from '../agent/findings';
import { Voice } from './Voice';
import { PhotoFlow } from './PhotoFlow';
import { DataPanel } from './DataPanel';
import { consentValid, loadAiSettings, saveAiSettings, validateEndpoint, type AiSettings } from '../ai/config';
import { PRESETS } from '../agent/byok';
import { runAgentLoop } from '../agent/agentLoop';
import { createKeyStore } from '../ai/keyStore';


const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

interface MessageRow {
  id: string;
  role: 'user' | 'assistant' | 'system';
  raw_text: string;
  created_at: string;
}

interface ReceiptPayload {
  recordId?: string;
  localDate?: string;
  mealType?: string;
  items?: { name: string; grams: number; categories: Category[]; confidence: string }[];
}

interface WeekPoint {
  date: string;
  covered: number;
  valid: boolean;
}

interface FindingsResult {
  valid: boolean;
  findings: { code: string; title: string; detail: string }[];
  kcalNote: string | null;
}

type InlineCard =
  | { kind: 'analysis'; points: WeekPoint[]; validDays: number; findings: string }
  | { kind: 'plan'; rows: Awaited<ReturnType<typeof proposePlan>> };

interface Snapshot {
  inline: InlineCard | null;
  messages: MessageRow[];
  coverage: ReturnType<typeof coverageOfItems>;
  kcal: number;
  receipt: ToolReceipt | null;
  week: WeekPoint[];
  findings: FindingsResult | null;
  aiReady: boolean;
}

type View = 'chat' | 'library' | 'voice' | 'photo' | 'settings' | 'data';

function dateLabel(): string {
  const d = new Date();
  return `${WEEKDAY[d.getDay()]} · ${d.getMonth() + 1}月${d.getDate()}日`;
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function nextDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function load(db: ReturnType<typeof getDb>): Promise<Snapshot> {
  const messages = await db.all<MessageRow>(
    "SELECT id, role, raw_text, created_at FROM messages WHERE conversation_id = 'main' ORDER BY created_at",
  );
  const today = nutritionDate(new Date()).date;
  const items = await itemsOnDate(db, today);
  const coverage = coverageOfItems(today, items);
  const kcal = Math.round(items.reduce((sum, i) => sum + (i.kcal_100 === null ? 0 : (i.kcal_100 * i.grams) / 100), 0));
  const week = await weekCoverage(db, today);
  let findings: FindingsResult | null = null;
  try {
    findings = await analyzeDay(db, today, DAY_GATE_DEFAULT);
  } catch {
    findings = null;
  }
  const row = (await db.all<{ result_json: string | null; status: string }>(
    "SELECT result_json, status FROM tool_calls WHERE tool = 'log' ORDER BY created_at DESC LIMIT 1",
  ))[0];
  let receipt: ToolReceipt | null = null;
  if (row?.result_json) {
    try {
      const parsed = JSON.parse(row.result_json) as { summary?: string; payload?: ReceiptPayload };
      receipt = {
        ok: row.status === 'ok', status: row.status === 'ok' ? 'ok' : 'failed', tool: 'log',
        code: 'ok', summary: parsed.summary ?? '', payload: parsed.payload,
        idempotencyKey: '', needsConfirm: false,
      };
    } catch {
      receipt = null;
    }
  }
  let aiReady = false;
  try {
    const ai = await loadAiSettings(db);
    aiReady = consentValid(ai) && (await createKeyStore().read()) !== null;
  } catch {
    aiReady = false;
  }
  // 最近的分析/排膳调用 → 对话流内卡片（分析始终以对话形式呈现，不切页）
  const lastQuery = (await db.all<{ result_json: string | null; created_at: string }>(
    "SELECT result_json, created_at FROM tool_calls WHERE tool IN ('query_analysis','plan') ORDER BY created_at DESC LIMIT 1",
  ))[0];
  let inline: InlineCard | null = null;
  if (lastQuery?.result_json) {
    try {
      const parsed = JSON.parse(lastQuery.result_json) as { payload?: Record<string, unknown> };
      if (parsed.payload && typeof parsed.payload === 'object' && 'coverage' in parsed.payload) {
        const f = await analyzeDay(db, today, DAY_GATE_DEFAULT);
        inline = {
          kind: 'analysis',
          points: week,
          validDays: week.filter((p) => p.valid).length,
          findings: f.findings.map((x) => x.title).join('；') || '记录还不够完整，先不下缺口结论',
        };
      } else {
        inline = { kind: 'plan', rows: await proposePlan(db, nextDateKey()) };
      }
    } catch {
      inline = null;
    }
  }
  return { inline, messages, coverage, kcal, receipt, week, findings, aiReady };
}

/** 主对话帧：唯一入口。原文先落库，执行器写记录，卡片只渲染回执与本地汇总。 */
export function Chat() {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>('chat');
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [library, setLibrary] = useState<LibraryRow[]>([]);

  const db = getDb();
  const streamRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    void load(db).then(setSnap);
  }, [db]);

  // 新消息自动滚到底（仅当已贴近底部，避免抢历史阅读）
  useEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [snap?.messages.length]);

  // 键盘弹起：把 composer 顶到可视区下沿，避免被遮住
  useEffect(() => {
    if (!('visualViewport' in window)) return undefined;
    const vv = window.visualViewport as VisualViewport;
    const apply = (): void => {
      document.documentElement.style.setProperty('--kb', `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
    };
  }, []);

  const refresh = async (): Promise<void> => setSnap(await load(db));

  const pushAssistant = async (text: string): Promise<void> => {
    await insertMessage(db, {
      id: crypto.randomUUID(), conversationId: 'main', role: 'assistant', kind: 'text',
      rawText: text, clientMsgId: crypto.randomUUID(),
    });
  };

  const send = async (text: string): Promise<void> => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const clientMsgId = crypto.randomUUID();
      const ingested = await ingest(db, {
        conversationId: 'main', clientMsgId, role: 'user', kind: 'text', text: trimmed, online: true,
      });
      // 主路径：AI 全权写入（模型只产类型化调用，执行器校验后落库）
      const settings = (await loadAiSettings(db).catch(() => null)) ?? undefined;
      if (settings === undefined) throw new Error('设置读取失败');
      const loop = await runAgentLoop({
        db,
        conversationId: 'main',
        turnId: crypto.randomUUID(),
        text: trimmed,
        today: new Date().toISOString().slice(0, 10),
        settings,
        clientMsgId,
        messageId: ingested.messageId,
      });

      if (loop.usedAi && loop.reply.trim()) {
        await pushAssistant(loop.reply);
      } else if (!loop.usedAi && loop.failure === 'no_key') {
        // 未接模型：确定性本地直记兜底（同样走执行器三层校验）
        const parsed = await localParse(db, trimmed);
        if (parsed.items.length > 0) {
          const receipt = await executeTool(db, {
            turnId: crypto.randomUUID(),
            callIndex: 0,
            tool: 'log',
            args: {
              items: parsed.items.map((i) => ({ name: i.name, grams_low: i.grams_low, grams_high: i.grams_high, categories: i.categories })),
              note: trimmed,
            },
            conversationId: 'main',
            clientMsgId,
            messageId: ingested.messageId,
          });
          await pushAssistant(receipt.ok ? receipt.summary : `没记上：${receipt.summary}`);
        }
      }
      setDraft('');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  // 分析：只读查询经执行器，结论与柱图作为对话里的卡片
  const runAnalysis = async (): Promise<void> => {
    const receipt = await executeTool(db, {
      turnId: crypto.randomUUID(), callIndex: 0, tool: 'query_analysis', args: {},
      conversationId: 'main', clientMsgId: crypto.randomUUID(),
    });
    const summary = String(receipt.summary ?? '');
    await pushAssistant(summary || '分析完成。');
    await refresh();
  };

  // 排膳：提议不落已吃，卡片里点『就这样』才写库
  const runPlan = async (): Promise<void> => {
    await executeTool(db, {
      turnId: crypto.randomUUID(), callIndex: 0, tool: 'plan', args: { date: nextDateKey() },
      conversationId: 'main', clientMsgId: crypto.randomUUID(),
    });
    await pushAssistant('按这周缺的品类排了明天，看看要不要改。');
    await refresh();
  };

  const acceptPlan = async (): Promise<void> => {
    await executeTool(db, {
      turnId: crypto.randomUUID(), callIndex: 0, tool: 'plan',
      args: { date: nextDateKey(), accept: true }, conversationId: 'main', clientMsgId: crypto.randomUUID(),
    });
    await pushAssistant('排膳已确认，按计划时间提醒。');
    await refresh();
  };

  const openLibrary = async (): Promise<void> => {
    setLibrary(await libraryRows(db, 100));
    setView('library');
  };

  let body: ComponentChildren = null;
  if (view === 'chat') body = <ChatBody snap={snap} streamRef={streamRef} onAcceptPlan={() => void acceptPlan()} />;
  if (view === 'library') body = <LibraryBody rows={library} />;
  if (view === 'settings') body = <SettingsBody onBack={() => setView('chat')} onOpenData={() => setView('data')} />;
  if (view === 'data') body = <DataPanel db={db} onBack={() => setView('settings')} />;

  return (
    <div class="chat">
      <header class="chat__bar">
        <button type="button" class="chat__brand" onClick={() => void openLibrary()} aria-label="存储库（入口待定）">
          <span class="chat__ring" aria-hidden="true" />
          {view === 'library' ? '存储库' : 'nutriledger'}
        </button>
        <span class="chat__date">v1.0.0 · {snap?.aiReady ? '已接模型' : '本地直记'} · {view === 'library' ? '账本' : dateLabel()}</span>
        <button type="button" class="chat__gear" aria-label="设置（接入外部 API）" onClick={() => setView('settings')}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <circle cx="12" cy="12" r="3.2" />
            <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5 5l2.1 2.1M16.9 16.9L19 19M19 5l-2.1 2.1M7.1 16.9L5 19" />
          </svg>
        </button>
      </header>

      {view === 'voice'
        ? <Voice onDone={() => void refresh().then(() => setView('chat'))} />
        : null}
      {view === 'photo' ? <PhotoFlow onDone={() => void refresh().then(() => setView('chat'))} /> : body}

      <div class="chat__chips">
        {view === 'chat'
          ? ['午餐吃什么好', '看看这周', '帮我排明天'].map((chip) => (
              <button
                key={chip}
                type="button"
                class="chip"
                onClick={() => (chip === '看看这周' ? void runAnalysis() : chip === '帮我排明天' ? void runPlan() : void send(chip))}
              >
                {chip}
              </button>
            ))
          : <button type="button" class="chip" onClick={() => setView('chat')}>返回对话</button>}
      </div>

      <form
        class="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
          taRef.current?.focus();
        }}
      >
        {view !== 'voice' ? (
          <>
            <button type="button" class="composer__ic composer__ic--cam" aria-label="拍照" onClick={() => setView('photo')}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="3" y="7" width="18" height="13" rx="3" />
                <circle cx="12" cy="13.5" r="3.4" />
                <path d="M8.5 7l1.4-2.4h4.2L15.5 7" />
              </svg>
            </button>
            <button type="button" class="composer__ic composer__ic--mic" aria-label="语音" onClick={() => setView('voice')}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          </>
        ) : null}
        <textarea
          ref={taRef}
          class="composer__input"
          rows={1}
          value={draft}
          placeholder={placeholderFor(view === 'voice' ? 'chat' : view)}
          aria-label="对话输入"
          onInput={(event) => {
            const target = event.target as HTMLTextAreaElement;
            setDraft(target.value);
            target.style.height = 'auto';
            target.style.height = `${Math.min(target.scrollHeight, 110)}px`;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send(draft);
            }
          }}
        />
        <button type="submit" class="composer__send" aria-label="发送" disabled={!draft.trim()}>
          ↑
        </button>
      </form>
    </div>
  );
}

function placeholderFor(view: View): string {
  switch (view) {
    case 'library':
      return '改一条记录…';
    case 'settings':
      return '改一条记录…';
    default:
      return '说说你吃了什么…';
  }
}

function ChatBody({ snap, streamRef, onAcceptPlan }: { snap: Snapshot | null; streamRef: RefObject<HTMLDivElement | null>; onAcceptPlan: () => void }) {
  return (
    <div class="chat__stream" ref={streamRef}>
      {snap && snap.messages.length === 0 ? <p class="chat__hello">想记什么，直接说。</p> : null}
      {snap?.messages.map((row) => (
        <div key={row.id} class={`chat__row chat__row--${row.role}`}>
          {row.role === 'user'
            ? <div class="chat__bubble">{row.raw_text}</div>
            : <div class="chat__ai">{row.raw_text}</div>}
          <div class="chat__time">{timeLabel(row.created_at)}</div>
        </div>
      ))}
      {snap?.receipt && snap.receipt.ok && snap.receipt.payload ? <ReceiptCard receipt={snap.receipt} /> : null}
      {snap?.inline?.kind === 'analysis' ? (
        <section class="card analysis">
          <h3 class="card__title">每日品类数</h3>
          <div class="bars">
            {snap.inline.points.map((point) => {
              const height = Math.round((point.covered / Math.max(1, ...snap.inline?.kind === 'analysis' ? snap.inline.points.map((p) => p.covered) : [1])) * 72);
              const level = point.covered >= 6 ? 'hi' : point.covered >= 4 ? 'mid' : 'low';
              return (
                <div class="bar-col" key={point.date}>
                  <i class={`bar bar--${level}`} style={{ height: `${height}px` }} />
                  <span>{WEEKDAY[new Date(`${point.date}T12:00:00`).getDay()]?.slice(1) ?? ''}</span>
                </div>
              );
            })}
          </div>
          <div class="analysis__foot"><span>有效记录 {snap.inline.validDays} 天</span><span>{snap.inline.findings}</span></div>
        </section>
      ) : null}
      {snap?.inline?.kind === 'plan' ? (
        <section class="card plan">
          {(snap.inline.rows ?? []).map((row) => (
            <div class="plan__row" key={`${row.category}-${row.dish}`}>
              <span class="plan__meal">{CATEGORY_LABEL[row.category]}</span>
              <span class="plan__dish">{row.dish}<small>{row.reason}</small></span>
            </div>
          ))}
          <div class="chips" style={{ marginTop: 10 }}>
            <button type="button" class="chip chip--on" onClick={onAcceptPlan}>就这样</button>
          </div>
        </section>
      ) : null}
    </div>
  );
}


function ReceiptCard({ receipt }: { receipt: ToolReceipt }) {
  const payload = receipt.payload as ReceiptPayload;
  if (!payload || !payload.recordId) return null;
  return (
    <section class="card chat__receipt">
      <div class="chat__receipt-title">记下了，按{MEAL_LABEL[(payload.mealType ?? 'snack') as keyof typeof MEAL_LABEL] ?? '加餐'}算。</div>
      <ul class="chat__receipt-list">
        {(payload.items ?? []).map((item, index) => (
          <li key={`${item.name}-${index}`}>{item.name} 约 {item.grams}g</li>
        ))}
      </ul>
    </section>
  );
}



function LibraryBody({ rows }: { rows: LibraryRow[] }) {
  return (
    <div class="chat__stream">
      <div class="libsearch">
        <input class="libsearch__input" placeholder="⌕ 搜吃过的东西，或问我" aria-label="搜索记录" />
      </div>
      <div class="liblist">
        {rows.length === 0 ? <p class="muted" style={{ padding: '12px 2px' }}>还没有记录。</p> : null}
        {rows.map((row) => (
          <div class="rec" key={row.id}>
            <span class="rec__main">
              <b>{row.name}</b>
              <small>{sourceLabel(row)} · 约 {row.grams}g</small>
            </span>
            <span class="rec__kcal">
              <b>{row.kcal === null ? '—' : row.kcal}</b>
              <small>kcal</small>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** AI 设置：填自己的端点与 Key（Key 只进 KeyStore），不碰旧设置页 */
function SettingsBody({ onBack, onOpenData }: { onBack: () => void; onOpenData: () => void }) {
  const db = getDb();
  const store = createKeyStore();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setSettings(await loadAiSettings(db));
      } catch {
        setSettings(null);
      }
    })();
  }, [db]);

  if (!settings) return <div class="chat__stream"><p class="muted">数据层还没就绪，稍后再来。</p></div>;

  const persist = async (patch: Partial<AiSettings>): Promise<void> => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await saveAiSettings(db, next);
  };

  const endpointCheck = settings.endpoint ? validateEndpoint(settings.endpoint) : { ok: false, reason: '还没填端点' };
  const consented = consentValid(settings);
  const canSaveKey = keyInput.trim().length > 0 && endpointCheck.ok;

  return (
    <div class="chat__stream">
      <div class="msg ai">AI 只认菜名和克数，营养数字永远本地算。不接也能用（本地直记）。</div>
      <section class="card settings">
        <h3 class="card__title">通道</h3>
        <div class="chips">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              class={`chip ${settings.provider === preset.id ? 'chip--on' : ''}`}
              onClick={() => void persist({
                provider: preset.id, endpoint: preset.endpoint, model: preset.model,
                consentedHost: null, consentedModel: null,
              })}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <label class="settings__label">端点（https）
          <input class="settings__input" value={settings.endpoint} placeholder="https://主机/v1/chat/completions"
            onInput={(event) => void persist({ endpoint: (event.target as HTMLInputElement).value })} />
        </label>
        {!endpointCheck.ok ? <p class="settings__hint">{endpointCheck.reason}</p> : null}
        <label className="settings__label">模型 ID
          <input class="settings__input" value={settings.model} placeholder="如 gpt-4o-mini / qwen-vl-plus"
            onInput={(event) => void persist({ model: (event.target as HTMLInputElement).value })} />
        </label>
        <label className="settings__label">API Key（只存本机 KeyStore）
          <input class="settings__input" type="password" value={keyInput} placeholder="sk-…"
            onInput={(event) => setKeyInput((event.target as HTMLInputElement).value)} />
        </label>
        <div class="chips">
          <button type="button" class="chip chip--on" disabled={!canSaveKey}
            onClick={async () => {
              await store.write(keyInput);
              await persist({ consentedHost: new URL(settings.endpoint).host, consentedModel: settings.model });
              setKeyInput('');
              setStatus('已保存：Key 在本机，端点与模型已重新同意');
            }}>
            保存 Key
          </button>
          <button type="button" class="chip"
            onClick={async () => { await store.clear(); setStatus('本机 Key 已删除'); }}>
            删除本机 Key
          </button>
          <button type="button" class="chip" onClick={onBack}>返回对话</button>
        </div>
        {status ? <p className="settings__hint">{status}</p> : null}
        <p className="settings__hint">当前状态：{consented ? '已接模型，可用拍照/语音识别' : '未接模型，走本地直记'}</p>
        <div className="chips">
          <button type="button" className="chip" onClick={onOpenData}>数据与隐私</button>
        </div>
      </section>
    </div>
  );
}
