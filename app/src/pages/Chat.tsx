import { getDb } from '../state/app';
import { useState, useEffect } from 'preact/hooks';
import { ingest } from '../agent/runtime';
import { executeTool, type ToolReceipt } from '../agent/executor';
import { localParse } from '../agent/localParse';
import { insertMessage, itemsOnDate } from '../agent/store';
import { CATEGORY_LABEL, coverageOfItems, type Category } from '../agent/categories';
import { nutritionDate } from '../agent/mealTime';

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

interface Snapshot {
  messages: MessageRow[];
  coverage: ReturnType<typeof coverageOfItems>;
  kcal: number;
  receipt: ToolReceipt | null;
}

function dateLabel(): string {
  const d = new Date();
  return `${WEEKDAY[d.getDay()]} · ${d.getMonth() + 1}月${d.getDate()}日`;
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const MEAL_LABEL: Record<string, string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐/夜宵' };

async function lastLogReceipt(db: ReturnType<typeof getDb>): Promise<{ summary: string } | null> {
  const row = (await db.all<{ result_json: string | null; status: string }>(
    "SELECT result_json, status FROM tool_calls WHERE tool = 'log' ORDER BY created_at DESC LIMIT 1",
  ))[0];
  if (!row?.result_json || row.status !== 'ok') return null;
  try {
    return JSON.parse(row.result_json) as { summary: string };
  } catch {
    return null;
  }
}

async function load(db: ReturnType<typeof getDb>): Promise<Snapshot> {
  const messages = await db.all<MessageRow>(
    "SELECT id, role, raw_text, created_at FROM messages WHERE conversation_id = 'main' ORDER BY created_at",
  );
  const today = nutritionDate(new Date()).date;
  const items = await itemsOnDate(db, today);
  const coverage = coverageOfItems(today, items);
  const kcal = Math.round(items.reduce((sum, i) => sum + (i.kcal_100 === null ? 0 : (i.kcal_100 * i.grams) / 100), 0));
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
  return { messages, coverage, kcal, receipt };
}

/** 主对话帧：唯一入口。原文先落库，执行器写记录，卡片只渲染回执与本地汇总。 */
export function Chat() {
    const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [snap, setSnap] = useState<Snapshot | null>(null);

  const db = getDb();

  useEffect(() => {
    void load(db).then(setSnap);
  }, [db]);

  const send = async (text: string): Promise<void> => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const clientMsgId = crypto.randomUUID();
      const ingested = await ingest(db, {
        conversationId: 'main', clientMsgId, role: 'user', kind: 'text', text: trimmed, online: true,
      });
      // 无模型时的本地直记（确定性切词 + 本地库匹配）；有模型后由 tool call 接管同一条执行器
      const parsed = await localParse(db, trimmed);
      if (parsed.items.length > 0) {
        await executeTool(db, {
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
        const receipt = await lastLogReceipt(db);
        if (receipt?.summary) {
          await insertMessage(db, {
            id: crypto.randomUUID(), conversationId: 'main', role: 'assistant', kind: 'text',
            rawText: receipt.summary, clientMsgId: `reply-${clientMsgId}`,
          });
        }
      }
      setDraft('');
      setSnap(await load(db));
    } finally {
      setBusy(false);
    }
  };

  const coverage = snap?.coverage;
  const mains = coverage ? (['grain_potato', 'vegetable', 'fruit', 'meat_poultry', 'aquatic', 'egg', 'dairy', 'soy_nut', 'fat_oil', 'other'] as Category[]) : [];

  return (
    <div class="chat">
      <header class="chat__bar">
        <span class="chat__brand">
          <span class="chat__ring" aria-hidden="true" />
          nutriledger
        </span>
        <span class="chat__date">{dateLabel()}</span>
      </header>

      <div class="chat__stream">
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
        {coverage ? (
          <section class="card chat__coverage">
            <div class="chat__coverage-head">
              <span class="muted">今日品类</span>
              <span class="tag tag--gold">{missingLabels(coverage)}</span>
            </div>
            <div class="chat__big">
              <span class="chat__big-n">{coverage.covered}</span>
              <span class="chat__big-t"> / 10 类</span>
            </div>
            <div class="chips">
              {mains.map((c) => (
                <span key={c} class={`chip ${coverage.coveredList.includes(c) ? 'chip--on' : 'chip--off'}`}>
                  {CATEGORY_LABEL[c]}
                </span>
              ))}
            </div>
            <div class="chat__foot">摄入参考：约 {snap?.kcal ?? 0} kcal</div>
          </section>
        ) : null}
      </div>

      <div class="chat__chips">
        {['午餐吃什么好', '看看这周', '帮我排明天'].map((chip) => (
          <button key={chip} type="button" class="chip" onClick={() => void send(chip)}>
            {chip}
          </button>
        ))}
      </div>

      <form
        class="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <input
          class="composer__input"
          value={draft}
          placeholder="说说你吃了什么…"
          aria-label="记一餐"
          onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
        />
        <button type="submit" class="composer__send" aria-label="发送" disabled={!draft.trim()}>
          ↑
        </button>
      </form>
    </div>
  );
}

function missingLabels(coverage: ReturnType<typeof coverageOfItems>): string {
  const missing = coverage.missing.filter((c) => c !== 'fat_oil' && c !== 'other');
  if (missing.length === 0) return '都齐了';
  return `还差${missing.slice(0, 2).map((c) => CATEGORY_LABEL[c]).join('、')}`;
}

function ReceiptCard({ receipt }: { receipt: ToolReceipt }) {
  const payload = receipt.payload as ReceiptPayload;
  if (!payload || !payload.recordId) return null;
  return (
    <section class="card chat__receipt">
      <div class="chat__receipt-title">记下了，按{MEAL_LABEL[payload.mealType ?? 'snack'] ?? '加餐'}算。</div>
      <ul class="chat__receipt-list">
        {(payload.items ?? []).map((item, index) => (
          <li key={`${item.name}-${index}`}>{item.name} 约 {item.grams}g</li>
        ))}
      </ul>
    </section>
  );
}
