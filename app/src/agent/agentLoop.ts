/**
 * AI 全权写入链路（唯一入口 runAgentLoop）。
 *
 * 职责边界（红线）：
 * - 模型只做识别与排序，永远不产出营养数字、不直接写库；
 * - 写库一律经 executor.executeTool（zod 契约校验 → 权限分级 → 幂等 → 事务 → 审计）；
 * - 回复只由执行器回执 summary 合成，模型自由文本里的数字一律不进回复、不进库；
 * - 未配置 / 未同意 / 调用失败 → usedAi:false，交上层走本地直记；
 * - 假设 / 计划类句子只允许只读分析工具，零写入。
 */
import type { Db } from '../db/port';
import type { AiSettings } from '../ai/config';
import { chatWithLedger, channelFromSettings, type ChatMessage, type ChatResult } from './byok';
import { executeTool, type ToolReceipt } from './executor';
import { buildContext } from './runtime';
import { CATEGORIES } from './categories';
import type { ToolName } from './tools';

export type ChatFailure = NonNullable<ChatResult['failure']>;

/** 通道三件套；Key 只来自 KeyStore，不落设置表 */
export interface AgentChannel {
  endpoint: string;
  model: string;
  apiKey: string;
}

export type ChannelResolver = (settings: AiSettings) => Promise<AgentChannel | null>;

/** 注入点：默认 chatWithLedger（调用 + 记账一体），测试可换 */
export interface AgentChatRequest {
  endpoint: string;
  model: string;
  apiKey: string;
  messages: ChatMessage[];
  provider?: string;
  turnId?: string | null;
  clientMsgId?: string | null;
  timeoutMs?: number;
}

export type ChatRunner = (db: Db, request: AgentChatRequest) => Promise<ChatResult>;

export interface AgentLoopInput {
  db: Db;
  conversationId: string;
  turnId: string;
  messageId?: string | null;
  /** 第一层幂等键：用户消息创建瞬间生成，重试必须复用 */
  clientMsgId?: string | null;
  text: string;
  /** 营养日（YYYY-MM-DD），决定今日口径与上下文覆盖 */
  today: string;
  settings: AiSettings;
  channel?: ChannelResolver;
  chat?: ChatRunner;
  timeoutMs?: number;
  /** must_confirm / ask_first 类工具的显式确认 */
  confirm?: boolean;
}

export interface SkippedCall {
  tool: string;
  reason: string;
}

export interface AgentLoopResult {
  /** false 时上层必须走本地直记 */
  usedAi: boolean;
  /** 回执 summary 合成文本；无回执时退回模型文本 */
  reply: string;
  receipts: ToolReceipt[];
  /** 真正落库的调用数（只读工具不算） */
  writes: number;
  failure: ChatFailure | null;
  /** 模型原文，仅用于排查，不进回复主体 */
  modelContent: string;
  /** 被假设/计划门控拦下的调用 */
  skipped: SkippedCall[];
  hypothetical: boolean;
}

export interface ParsedCall {
  tool: string;
  args: unknown;
}

/** 只读工具：假设/计划类句子只允许这些（零写入保证） */
export const READ_ONLY_TOOLS: readonly ToolName[] = ['query_analysis'];

export function buildSystemPrompt(today: string): string {
  return [
    '你是本地营养账本的「识别与排序」层。你只做两件事：把用户的话识别成结构化事实，以及决定调用哪个本地工具。',
    '',
    '红线（不可违背）：',
    '1. 你永远不输出营养数字。禁止写出 kcal、热量、蛋白质、脂肪、碳水、钠、克数等任何营养数值。所有营养数值由本地食物库计算，你说出的数字一律不被采信、不会入库。',
    '2. 你不能直接写库。唯一能影响数据的途径是返回类型化 tool_calls，由本地执行器做契约校验、数值计算、落库与审计。',
    '3. 只做识别与排序：菜名、克数区间、品类标签、餐次、日期。不做算术，不做营养判断。',
    '',
    '必须用类型化 tool_calls 返回，二选一：',
    'A) OpenAI function calling 格式：',
    '{"tool_calls":[{"id":"c1","type":"function","function":{"name":"log","arguments":"{\\"items\\":[...]}"}}]}',
    'B) JSON 数组格式：',
    '[{"tool":"log","args":{"items":[...]}}]',
    'arguments 必须是 JSON 对象（A 格式中是字符串化的 JSON）。只允许工具：log / correct / delete / query_analysis / plan / adjust / remember / set_goal / forget。',
    '',
    '判断规则：',
    '- 用户的话只是假设、提问、计划，或明说「不记 / 不用记 / 别推荐」时，禁止调用任何写工具；只回文本，或调用 query_analysis。',
    '- 不确定的份量用 grams_low / grams_high 区间表达，不要编造精确克数。',
    `- 品类只能取：${CATEGORIES.join(' / ')}。`,
    '- 一次 log 最多 12 个条目。',
    '',
    '工具参数：',
    '- log: {items:[{name, grams_low, grams_high, grams?, categories[], confidence?}], meal_type?, date?, note?}',
    '- query_analysis: {date?, scope?}',
    '- remember: {kind: allergy|preference|habit|fact, subject, predicate, value}',
    '- plan: {date, focus?, accept?}',
    '- correct: {record_id, changes:{meal_type?, note?, grams?}}',
    '- adjust: {item_id, grams}',
    '- delete: {record_id}',
    '- set_goal: {kcal, protein_g?, fat_g?, carb_g?, basis?}',
    '- forget: {fact_id}',
    '',
    `餐次：breakfast / lunch / dinner / snack。日期格式 YYYY-MM-DD。今天是 ${today}（营养日口径）。`,
  ].join('\n');
}

const HYPOTHETICAL_PATTERNS: readonly RegExp[] = [
  /如果|要是|假如|倘若|假设|万一|若是/,
  /会不会|可不可以|要不要|是不是|能不能|该不该|行不行|可以吗|行吗|好吗/,
  /算一算|算算|大概多少|大约多少|会超|会怎样|会缺|能达标|会胖|会瘦/,
  /不记|别记|不用记|先不|别推荐/,
  /打算|计划|准备(吃|喝|点|开始|好)|想(吃|喝|换|改)/,
];

/** 假设 / 计划类句子：这类话不描述已发生的进食，一律不得产生写调用 */
export function isHypothetical(text: string): boolean {
  const t = text.replace(/\s+/gu, '');
  if (!t) return false;
  return HYPOTHETICAL_PATTERNS.some((re) => re.test(t));
}

function extractJson(content: string): string | null {
  const text = content.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  const start = candidate.search(/[[{]/);
  if (start < 0) return null;
  const end = Math.max(candidate.lastIndexOf(']'), candidate.lastIndexOf('}'));
  if (end <= start) return null;
  return candidate.slice(start, end + 1);
}

function parseArgs(value: unknown): unknown {
  if (typeof value === 'string') {
    const t = value.trim();
    if (!t) return {};
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return {};
    }
  }
  if (value !== null && typeof value === 'object') return value;
  return {};
}

function normalizeCalls(parsed: unknown, out: ParsedCall[]): void {
  const push = (entry: unknown): void => {
    if (entry === null || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const fn = obj['function'];
    if (fn !== null && typeof fn === 'object') {
      const f = fn as Record<string, unknown>;
      if (typeof f['name'] === 'string') out.push({ tool: f['name'], args: parseArgs(f['arguments']) });
      return;
    }
    const name = typeof obj['name'] === 'string' ? obj['name'] : typeof obj['tool'] === 'string' ? obj['tool'] : null;
    if (!name) return;
    const raw = obj['arguments'] ?? obj['args'] ?? obj['input'] ?? obj['parameters'] ?? obj['payload'] ?? {};
    out.push({ tool: name, args: parseArgs(raw) });
  };

  if (Array.isArray(parsed)) {
    for (const entry of parsed) push(entry);
    return;
  }
  if (parsed !== null && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['tool_calls', 'calls', 'actions'] as const) {
      const list = obj[key];
      if (Array.isArray(list)) {
        for (const entry of list) push(entry);
        return;
      }
    }
    if ('function' in obj || 'name' in obj || 'tool' in obj) push(obj);
  }
}

/**
 * 兼容两种格式：OpenAI function calling（arguments 为字符串化 JSON）
 * 与裸 JSON 数组（args 为对象）。解析不出来就返回空数组——宁可让上层走本地直记，也不猜。
 */
export function parseToolCalls(content: string): ParsedCall[] {
  const raw = extractJson(content);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  const out: ParsedCall[] = [];
  normalizeCalls(parsed, out);
  return out;
}

/** 只有执行器回执 code === 'ok' 且不是只读工具，才算一次真实写入 */
function isWriteReceipt(receipt: ToolReceipt): boolean {
  return (
    receipt.ok &&
    receipt.status === 'ok' &&
    receipt.code === 'ok' &&
    !(READ_ONLY_TOOLS as readonly string[]).includes(receipt.tool)
  );
}

const emptyResult = (hypothetical: boolean, failure: ChatFailure | null): AgentLoopResult => ({
  usedAi: false,
  reply: '',
  receipts: [],
  writes: 0,
  failure,
  modelContent: '',
  skipped: [],
  hypothetical,
});

/**
 * 跑一轮：取通道 → 组上下文 → 调模型 → 解析 tool_calls → 逐个执行 → 合成回复。
 * 任何失败都返回 usedAi:false，绝不编造回执。
 */
export async function runAgentLoop(input: AgentLoopInput): Promise<AgentLoopResult> {
  const { db, conversationId, turnId, text, today, settings } = input;
  const clientMsgId = input.clientMsgId ?? null;
  const messageId = input.messageId ?? null;
  const hypothetical = isHypothetical(text);

  const resolveChannel: ChannelResolver = input.channel ?? channelFromSettings;
  const channel = await resolveChannel(settings);
  if (!channel) return emptyResult(hypothetical, 'no_key');

  const context = await buildContext(db, conversationId, today);
  const history = context.messages.filter((m) => m.role !== 'system');
  const last = history[history.length - 1];
  if (last && last.role === 'user' && last.text === text) history.pop();

  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(today) },
    ...history.map((m) => ({ role: m.role, content: m.text })),
    { role: 'user', content: text },
  ];

  const chat: ChatRunner = input.chat ?? chatWithLedger;
  const result = await chat(db, {
    endpoint: channel.endpoint,
    model: channel.model,
    apiKey: channel.apiKey,
    provider: settings.provider,
    messages,
    turnId,
    clientMsgId,
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
  });

  if (!result.ok) {
    return emptyResult(hypothetical, result.failure ?? 'http');
  }

  const receipts: ToolReceipt[] = [];
  const skipped: SkippedCall[] = [];
  let writes = 0;
  let callIndex = 0;

  for (const call of parseToolCalls(result.content)) {
    if (hypothetical && !(READ_ONLY_TOOLS as readonly string[]).includes(call.tool as ToolName)) {
      skipped.push({ tool: call.tool, reason: '假设/计划类句子只允许分析工具' });
      continue;
    }
    // 未知工具名也照发，由执行器契约层拒（返回 rejected/schema）
    const receipt = await executeTool(db, {
      turnId,
      callIndex,
      tool: call.tool as ToolName,
      args: call.args,
      conversationId,
      clientMsgId,
      messageId,
      ...(input.confirm === true ? { confirm: true } : {}),
    });
    callIndex += 1;
    receipts.push(receipt);
    if (isWriteReceipt(receipt)) writes += 1;
  }

  const reply = receipts.length > 0 ? receipts.map((r) => r.summary).join('；') : result.content.trim() || '没看明白，请再说一次';

  return {
    usedAi: true,
    reply,
    receipts,
    writes,
    failure: null,
    modelContent: result.content,
    skipped,
    hypothetical,
  };
}
