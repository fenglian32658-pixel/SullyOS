// 兔子机 · 活人感联动：打赏/打卡/离线评论/送礼/叫他买/主动送礼后，
// 角色下次私聊里自然提一句。事件先入本机队列，打开对应角色私聊时消费生成。
// 克制防刷：入队带概率、同一事件只提一次、每角色每天最多 2 条、无 API 静默。
import type { APIConfig, CharacterProfile, UserProfile } from '../types';
import { ContextBuilder } from './context';
import { resolveDialogueApi } from './characterApi';
import { safeResponseJson, extractContent, formatApiErrorPayload } from './safeApi';
import { affectionProactiveMultiplier, affectionChatLinkDailyMax } from './affectionTone';
import { isNovelTipEnabled } from './novelTipToggle';

export const CHAT_LINK_KEY = 'tuzi:chat-link:v1';
const MAX_PENDING = 50;
const EXPIRE_MS = 3 * 24 * 60 * 60 * 1000; // 超过 3 天没提就过期，不翻旧账
export const CHAT_LINK_DAILY_MAX = 2;

export type ChatLinkKind =
  | 'tip'              // 角色给小说打赏
  | 'checkin'          // 作者专区打卡
  | 'offline_comment'  // 离线评论/留言
  | 'gift_received'    // 用户送礼给角色
  | 'cart_buy'         // 叫角色帮买购物车
  | 'proactive_gift'   // 角色主动送礼给用户
  | 'affection_up';    // 亲密度升档

export interface ChatLinkEvent {
  id: string;
  charId: string;
  kind: ChatLinkKind;
  detail: string; // 给模型看的事件描述，如「给《xx》打赏了 66 兔子币」
  createdAt: number;
  attempts: number;
}

interface ChatLinkStore {
  enabled: boolean;
  pending: ChatLinkEvent[];
  sentLog: Record<string, number>; // `${charId}:${YYYY-MM-DD}` -> 当天已发条数
}

function loadStore(): ChatLinkStore {
  try {
    const raw = localStorage.getItem(CHAT_LINK_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ChatLinkStore>;
      return {
        enabled: p.enabled !== false,
        pending: Array.isArray(p.pending) ? p.pending.filter(e => e && e.id && e.charId) : [],
        sentLog: p.sentLog && typeof p.sentLog === 'object' ? p.sentLog : {},
      };
    }
  } catch { /* 静默 */ }
  return { enabled: true, pending: [], sentLog: {} };
}

function saveStore(store: ChatLinkStore): void {
  try {
    // sentLog 只留最近 7 天，避免无限膨胀
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const sentLog: Record<string, number> = {};
    for (const [k, v] of Object.entries(store.sentLog)) {
      const date = k.slice(k.lastIndexOf(':') + 1);
      if (new Date(`${date}T23:59:59`).getTime() >= cutoff) sentLog[k] = v;
    }
    localStorage.setItem(CHAT_LINK_KEY, JSON.stringify({
      enabled: store.enabled,
      pending: store.pending.slice(-MAX_PENDING),
      sentLog,
    }));
  } catch { /* 静默 */ }
}

export function isChatLinkEnabled(): boolean {
  return loadStore().enabled;
}

export function setChatLinkEnabled(enabled: boolean): void {
  const store = loadStore();
  store.enabled = enabled;
  if (!enabled) store.pending = []; // 关掉就清队列，不积压
  saveStore(store);
}

function dateKey(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 事件入队。chance 为入队概率（0-1，默认 1）：打赏/打卡这类高频事件传小概率，
 * 送礼/叫他买这类用户主动事件可传 1（但私聊提及时与商店反应错开，见 Chat 消费延迟）。
 * 同 id 去重，同一事件只提一次。开关关时不入队。
 */
export function queueChatLinkEvent(args: {
  id: string; charId: string; kind: ChatLinkKind; detail: string;
  createdAt?: number; chance?: number;
}): boolean {
  try {
    if (args.kind === 'tip' && !isNovelTipEnabled()) return false; // 小说打赏默认关
    // 兔子机亲密度缩放：入队概率乘亲密度倍率（0亲密度x0.4 / 50x1.0 / 100x1.6），
    // 亲密度低时克制、高时更主动；chance=1 的用户主动事件不受影响（封顶 1）。
    if (args.chance !== undefined) {
      const scaled = Math.min(1, args.chance * affectionProactiveMultiplier(args.charId));
      if (Math.random() > scaled) return false;
    }
    const store = loadStore();
    if (!store.enabled) return false;
    if (store.pending.some(e => e.id === args.id)) return false;
    store.pending.push({
      id: args.id, charId: args.charId, kind: args.kind,
      detail: args.detail.slice(0, 200),
      createdAt: args.createdAt ?? Date.now(), attempts: 0,
    });
    saveStore(store);
    return true;
  } catch { return false; }
}

/** 打开私聊时看该角色待提事件（受当天配额限制），过期事件顺手清掉。 */
export function peekChatLinkEvents(charId: string): ChatLinkEvent[] {
  const store = loadStore();
  if (!store.enabled) return [];
  const now = Date.now();
  const fresh = store.pending.filter(e => now - e.createdAt <= EXPIRE_MS);
  if (fresh.length !== store.pending.length) {
    store.pending = fresh;
    saveStore(store);
  }
  const sentToday = store.sentLog[`${charId}:${dateKey(now)}`] || 0;
  // 每日上限随亲密度：陌生1 / 熟悉·亲近2 / 亲密3（开关关时保持2）
  const quota = affectionChatLinkDailyMax(charId) - sentToday;
  if (quota <= 0) return [];
  return fresh.filter(e => e.charId === charId && (e.kind !== 'tip' || isNovelTipEnabled())).slice(0, quota);
}

/** 生成成功并已发进私聊：移除事件并记当天条数。 */
export function completeChatLinkEvents(ids: string[], charId: string): void {
  const store = loadStore();
  store.pending = store.pending.filter(e => !ids.includes(e.id));
  const key = `${charId}:${dateKey(Date.now())}`;
  store.sentLog[key] = (store.sentLog[key] || 0) + 1; // 一次消费合并成一条消息，只记 1 条
  saveStore(store);
}

/** 生成失败：尝试次数+1，满 2 次放弃，避免每次打开私聊都重试刷 API。 */
export function failChatLinkEvents(ids: string[]): void {
  const store = loadStore();
  store.pending = store.pending
    .map(e => (ids.includes(e.id) ? { ...e, attempts: e.attempts + 1 } : e))
    .filter(e => e.attempts < 2);
  saveStore(store);
}

type ApiMessage = { role: string; content: string };

/**
 * 把待提事件合并生成一句私聊消息（走角色独立 API，口吻按设定）。
 * 无 API 配置返回 null（调用方静默跳过、不消费事件）；API 失败抛错由调用方记 attempts。
 */
export async function generateChatLinkMessage(args: {
  apiConfig: APIConfig; char: CharacterProfile; user: UserProfile; events: ChatLinkEvent[];
}): Promise<string | null> {
  const { apiConfig, char, user, events } = args;
  if (!events.length) return null;
  const api = resolveDialogueApi(apiConfig, char);
  if (!api.baseUrl || !api.model) return null;
  const list = events.map(e => `- ${e.detail}`).join('\n');
  const messages = await ContextBuilder.buildCharacterRequest(
    {
      char, user, scene: 'chat.private',
      instructions: '你最近做了下面这些事，现在在私聊里自然地提一句，像真人随口提起，不要汇报式罗列，不要重复商店/评论区里已经说过的话。',
    },
    [{
      role: 'user',
      content: `（背景，你最近做的事：\n${list}\n）请按你的性格在私聊里提一句，一到两句口语短句，可以关心对方、催更、致谢或吐槽，符合你们的关系。只输出这句话本身，不要引号或前缀。`,
    }],
  );
  const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
    body: JSON.stringify({ model: api.model, messages, temperature: api.temperature ?? 0.95, max_tokens: 300, stream: false }),
    __sullyMeta: { appId: 'chat', appName: 'Message', purpose: '活人感联动私聊', charId: char.id, charName: char.name },
  } as RequestInit);
  const data = await safeResponseJson(response);
  if (!response.ok) throw new Error(`API Error ${response.status}: ${formatApiErrorPayload(data, response.status)}`);
  const content = extractContent(data).trim().replace(/^["「]|["」]$/g, '');
  if (!content) throw new Error('空回复');
  return content.slice(0, 300);
}
