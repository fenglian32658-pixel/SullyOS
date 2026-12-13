// 兔子机 · 虚拟经济系统：兔子币账户 / 小说打赏 / 礼物商店 / 购物车
// 全部是兔子机里的虚拟钱，不接真实支付。
// 数据存 localStorage（不改 DB schema、不动原存钱罐的真记账数据）；
// 角色好感没有现成字段，用本模块的亲密度数值 + 角色记忆双记录。
import type { APIConfig, CharacterProfile, NovelBook, UserProfile } from '../types';
import { ContextBuilder } from './context';
import { resolveDialogueApi } from './characterApi';
import { safeResponseJson, extractContent, formatApiErrorPayload } from './safeApi';
import { novelId, type NovelChapter } from './novelComments';
import { affectionTierOf, AFFECTION_TIER_LABEL, claimAffectionTierFeedback } from './affectionTone';
import { queueChatLinkEvent } from './chatLinkEvents';
import { isNovelTipEnabled } from './novelTipToggle';

export const CURRENCY_NAME = '兔子币';
export const INITIAL_BALANCE = 500; // 首次打开钱包的启动金
export const TIP_MAX = 200; // 单次打赏上限，防刷
const STORE_KEY = 'tuzi:wallet:v1';
const TIP_COOLDOWN_MS = 5 * 60 * 1000; // 同一本书求打赏冷却 5 分钟

export type GiftCategoryId = 'fresh' | 'plush' | 'useful' | 'precious';

export interface GiftCategory { id: GiftCategoryId; name: string; emoji: string; }

export const GIFT_CATEGORIES: GiftCategory[] = [
  { id: 'fresh', name: '鲜花甜品', emoji: '🌸' },
  { id: 'plush', name: '玩偶陪伴', emoji: '🧸' },
  { id: 'useful', name: '实用好物', emoji: '🎁' },
  { id: 'precious', name: '贵重心意', emoji: '💎' },
];

export interface GiftItem {
  id: string; name: string; emoji: string; price: number; desc: string;
  category: GiftCategoryId;
  /** 卡片渐变底色（CSS background 值，不用外链图片防失效） */
  gradient: string;
}

// 旧礼物 id 全部保留，旧订单/购物车能继续显示；新增礼物只追加新 id。
export const GIFT_CATALOG: GiftItem[] = [
  { id: 'flower', name: '一束小花', emoji: '💐', price: 18, desc: '不大，但心意到了', category: 'fresh', gradient: 'linear-gradient(135deg,#ffe4ec,#ffd6a5)' },
  { id: 'milktea', name: '奶茶', emoji: '🧋', price: 25, desc: '三分糖去冰', category: 'fresh', gradient: 'linear-gradient(135deg,#fde68a,#fca5a5)' },
  { id: 'cake', name: '小蛋糕', emoji: '🍰', price: 38, desc: '草莓味的', category: 'fresh', gradient: 'linear-gradient(135deg,#fbcfe8,#fef3c7)' },
  { id: 'macaron', name: '马卡龙礼盒', emoji: '🍬', price: 48, desc: '五颜六色的一小盒', category: 'fresh', gradient: 'linear-gradient(135deg,#ddd6fe,#fbcfe8)' },
  { id: 'fruit', name: '水果篮', emoji: '🧺', price: 68, desc: '新鲜的，拎着有点沉', category: 'fresh', gradient: 'linear-gradient(135deg,#bbf7d0,#fde68a)' },
  { id: 'plush', name: '兔子玩偶', emoji: '🐰', price: 88, desc: '软乎乎的兔子机同款', category: 'plush', gradient: 'linear-gradient(135deg,#fce7f3,#e0e7ff)' },
  { id: 'catplush', name: '猫咪抱枕', emoji: '🐱', price: 78, desc: '抱着睡刚刚好', category: 'plush', gradient: 'linear-gradient(135deg,#ffedd5,#fce7f3)' },
  { id: 'pillow', name: '云朵抱枕', emoji: '☁️', price: 98, desc: '软得像一团云', category: 'plush', gradient: 'linear-gradient(135deg,#e0f2fe,#ede9fe)' },
  { id: 'blanket', name: '毛绒小毯子', emoji: '🛋️', price: 118, desc: '追剧时盖腿上', category: 'plush', gradient: 'linear-gradient(135deg,#fef3c7,#fecdd3)' },
  { id: 'notebook', name: '手账本', emoji: '📓', price: 36, desc: '纸质很好，适合写点什么', category: 'useful', gradient: 'linear-gradient(135deg,#e7e5e4,#fef3c7)' },
  { id: 'mug', name: '马克杯', emoji: '☕', price: 48, desc: '每天都会用到的那种', category: 'useful', gradient: 'linear-gradient(135deg,#dbeafe,#ffedd5)' },
  { id: 'book', name: '一本书', emoji: '📚', price: 58, desc: '挑了很久才选的', category: 'useful', gradient: 'linear-gradient(135deg,#d1fae5,#dbeafe)' },
  { id: 'game', name: '游戏卡带', emoji: '🎮', price: 128, desc: '一起玩的那种', category: 'useful', gradient: 'linear-gradient(135deg,#c7d2fe,#fbcfe8)' },
  { id: 'scarf', name: '围巾', emoji: '🧣', price: 168, desc: '冬天用得上', category: 'useful', gradient: 'linear-gradient(135deg,#fecdd3,#e0e7ff)' },
  { id: 'headphones', name: '耳机', emoji: '🎧', price: 198, desc: '音质不错，听歌专用', category: 'useful', gradient: 'linear-gradient(135deg,#e2e8f0,#c7d2fe)' },
  { id: 'perfume', name: '香水', emoji: '🌸', price: 268, desc: '淡淡的花香', category: 'precious', gradient: 'linear-gradient(135deg,#fbcfe8,#ddd6fe)' },
  { id: 'brooch', name: '小胸针', emoji: '✨', price: 288, desc: '别在外套上很好看', category: 'precious', gradient: 'linear-gradient(135deg,#fef9c3,#fbcfe8)' },
  { id: 'bracelet', name: '手链', emoji: '📿', price: 368, desc: '细细的一条，很衬手腕', category: 'precious', gradient: 'linear-gradient(135deg,#ccfbf1,#fde68a)' },
  { id: 'watch', name: '手表', emoji: '⌚', price: 520, desc: '有点贵重了', category: 'precious', gradient: 'linear-gradient(135deg,#e2e8f0,#fef3c7)' },
  { id: 'ring', name: '戒指', emoji: '💍', price: 668, desc: '含义有点重，想清楚再送', category: 'precious', gradient: 'linear-gradient(135deg,#ffe4e6,#ede9fe)' },
  { id: 'necklace', name: '项链', emoji: '💎', price: 888, desc: '非常贵重，慎重', category: 'precious', gradient: 'linear-gradient(135deg,#cffafe,#ddd6fe)' },
];

export function giftCategoryName(id: GiftCategoryId): string {
  return GIFT_CATEGORIES.find(c => c.id === id)?.name ?? '礼物';
}

export interface WalletTx {
  id: string;
  kind: 'income' | 'expense' | 'refund';
  amount: number;
  label: string;
  detail?: string;
  charId?: string;
  charName?: string;
  bookId?: string;
  createdAt: number;
}

export interface CartItem { giftId: string; qty: number; }

export interface OrderItem { giftId: string; name: string; emoji: string; price: number; qty: number; }

export interface ShopOrder {
  id: string;
  items: OrderItem[];
  total: number;
  /** 谁付的钱 */
  payer: 'user' | 'character';
  /** 礼物给谁 */
  recipient: 'user' | 'character' | 'self';
  charId?: string;
  charName?: string;
  status: 'paid' | 'refused' | 'partial';
  reaction?: string;
  verdict?: GiftVerdict;
  affectionDelta?: number;
  refundAmount?: number;
  note?: string;
  createdAt: number;
}

export interface PendingMemory { charId: string; summary: string; mood: string; createdAt: number; }

export interface WalletStore {
  balance: number;
  seeded: boolean;
  txs: WalletTx[];
  cart: CartItem[];
  orders: ShopOrder[];
  /** 角色亲密度 0-100，默认 50；原角色档案没有好感字段，存在这里 */
  affection: Record<string, number>;
  /** 角色生日 'MM-DD'（原角色档案没有生日字段，存在钱包里随备份一起走） */
  birthdays: Record<string, string>;
  pendingMemories: PendingMemory[];
  tipCooldown: Record<string, number>;
}

const emptyStore = (): WalletStore => ({
  balance: 0, seeded: false, txs: [], cart: [], orders: [],
  affection: {}, birthdays: {}, pendingMemories: [], tipCooldown: {},
});

export function loadWallet(): WalletStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<WalletStore>;
      return { ...emptyStore(), ...p,
        txs: Array.isArray(p.txs) ? p.txs : [],
        cart: Array.isArray(p.cart) ? p.cart : [],
        orders: Array.isArray(p.orders) ? p.orders : [],
        affection: p.affection && typeof p.affection === 'object' ? p.affection : {},
        birthdays: p.birthdays && typeof p.birthdays === 'object' ? p.birthdays : {},
        pendingMemories: Array.isArray(p.pendingMemories) ? p.pendingMemories : [],
        tipCooldown: p.tipCooldown && typeof p.tipCooldown === 'object' ? p.tipCooldown : {},
      };
    }
  } catch { /* 静默 */ }
  // 首次使用：发启动金并记明细
  const store = emptyStore();
  store.balance = INITIAL_BALANCE;
  store.seeded = true;
  store.txs.push({ id: novelId('tx'), kind: 'income', amount: INITIAL_BALANCE, label: '启动金', detail: '兔子机送你的第一笔兔子币', createdAt: Date.now() });
  saveWallet(store);
  return store;
}

export function saveWallet(store: WalletStore): void {
  try {
    const trimmed: WalletStore = {
      ...store,
      txs: [...store.txs].sort((a, b) => b.createdAt - a.createdAt).slice(0, 300),
      orders: [...store.orders].sort((a, b) => b.createdAt - a.createdAt).slice(0, 200),
    };
    localStorage.setItem(STORE_KEY, JSON.stringify(trimmed));
  } catch { /* 静默 */ }
}

export function affectionOf(store: WalletStore, charId: string): number {
  const v = store.affection[charId];
  return typeof v === 'number' ? v : 50;
}

export function addAffection(store: WalletStore, charId: string, delta: number): number {
  const prev = affectionOf(store, charId);
  const next = Math.max(0, Math.min(100, prev + Math.round(delta)));
  store.affection[charId] = next;
  // 兔子机：亲密度升档时偶尔在私聊里提一句（同一角色同一档 7 天内只提一次，防刷；
  // 开关关或联动关时 claim/queue 内部会静默跳过）。
  const prevTier = affectionTierOf(prev);
  const nextTier = affectionTierOf(next);
  if (next > prev && nextTier !== prevTier && claimAffectionTierFeedback(charId, nextTier)) {
    queueChatLinkEvent({
      id: `link-affection-up-${charId}-${nextTier}-${Date.now()}`,
      charId, kind: 'affection_up',
      detail: `最近和对方走得更近了，关系到了「${AFFECTION_TIER_LABEL[nextTier]}」的程度，心里有点不一样的感觉，想在私聊里自然流露一点（不要提亲密度或分数）`,
      chance: 0.8,
    });
  }
  return next;
}

/** 记一笔账并改余额。expense 余额不足返回 false 且不记账。 */
export function applyTx(store: WalletStore, tx: Omit<WalletTx, 'id' | 'createdAt'> & { createdAt?: number }): boolean {
  const amount = Math.max(0, Math.round(tx.amount));
  if (amount <= 0) return false;
  if (tx.kind === 'expense' && store.balance < amount) return false;
  store.balance += tx.kind === 'expense' ? -amount : amount;
  store.txs.unshift({ ...tx, amount, id: novelId('tx'), createdAt: tx.createdAt ?? Date.now() });
  saveWallet(store);
  return true;
}

export function walletTotals(store: WalletStore): { income: number; expense: number; tipIncome: number } {
  let income = 0; let expense = 0; let tipIncome = 0;
  for (const tx of store.txs) {
    if (tx.kind === 'expense') expense += tx.amount;
    else income += tx.amount;
    if (tx.kind === 'income' && tx.label.includes('打赏')) tipIncome += tx.amount;
  }
  return { income, expense, tipIncome };
}

export function giftById(id: string): GiftItem | undefined {
  return GIFT_CATALOG.find(g => g.id === id);
}

export function cartTotal(cart: CartItem[]): number {
  return cart.reduce((acc, item) => acc + (giftById(item.giftId)?.price ?? 0) * item.qty, 0);
}

// ---------- 角色生日 ----------
export const BIRTHDAY_WINDOW_DAYS = 3; // 提前 3 天开始提醒
export const BIRTHDAY_AFFECTION_BONUS = 5; // 生日窗口内送礼（未被拒绝）额外亲密度

/** 校验并规范化 'MM-DD'，不合法返回 ''。2 月 29 日允许，非闰年按 2 月 28 日算。 */
export function normalizeBirthday(value: string): string {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec((value || '').trim());
  if (!m) return '';
  const month = Number(m[1]); const day = Number(m[2]);
  const maxDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (!maxDay || day < 1 || day > maxDay) return '';
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function setBirthday(store: WalletStore, charId: string, mmdd: string): void {
  const normalized = normalizeBirthday(mmdd);
  if (normalized) store.birthdays[charId] = normalized;
  else delete store.birthdays[charId];
  saveWallet(store);
}

/** 距下一次生日还有几天（今天生日=0）；没设/不合法返回 null。 */
export function daysUntilBirthday(mmdd: string | undefined, now = new Date()): number | null {
  const normalized = normalizeBirthday(mmdd || '');
  if (!normalized) return null;
  const [month, day] = normalized.split('-').map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const occurrence = (year: number) => {
    const d = new Date(year, month - 1, day);
    // 2 月 29 日在非闰年会滚到 3 月 1 日，拉回 2 月 28 日
    if (d.getMonth() !== month - 1) return new Date(year, month - 1, 0);
    return d;
  };
  let next = occurrence(today.getFullYear());
  if (next.getTime() < today.getTime()) next = occurrence(today.getFullYear() + 1);
  return Math.round((next.getTime() - today.getTime()) / 86400000);
}

export interface UpcomingBirthday { charId: string; charName: string; mmdd: string; days: number; }

export function upcomingBirthdays(
  store: WalletStore,
  characters: Pick<CharacterProfile, 'id' | 'name'>[],
  withinDays = BIRTHDAY_WINDOW_DAYS,
): UpcomingBirthday[] {
  return characters
    .map(c => ({ charId: c.id, charName: c.name, mmdd: store.birthdays[c.id] || '', days: daysUntilBirthday(store.birthdays[c.id]) }))
    .filter((x): x is UpcomingBirthday => x.days !== null && x.days <= withinDays)
    .sort((a, b) => a.days - b.days);
}

/** 生日推荐礼物：蛋糕/鲜花打头，再按余额挑一件像样的，贵重款只在买得起时推。 */
export function birthdayGiftRecommendations(balance: number): GiftItem[] {
  const picks = ['cake', 'flower', 'plush', 'perfume', 'necklace']
    .map(id => giftById(id)).filter((g): g is GiftItem => !!g);
  const affordable = picks.filter(g => g.price <= balance);
  return (affordable.length ? affordable : picks.slice(0, 3)).slice(0, 4);
}

// ---------- LLM 调用（与小说评论一致的写法） ----------
type ApiMessage = { role: string; content: string };

function hasApi(api: APIConfig): boolean { return !!(api.baseUrl && api.model); }

async function callLlm(api: APIConfig, messages: ApiMessage[], purpose: string, char?: CharacterProfile): Promise<string> {
  const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
    body: JSON.stringify({ model: api.model, messages, temperature: api.temperature ?? 0.95, max_tokens: 600, stream: false }),
    __sullyMeta: { appId: 'shop', appName: '商店', purpose, ...(char ? { charId: char.id, charName: char.name } : {}) },
  } as RequestInit);
  const data = await safeResponseJson(response);
  if (!response.ok) throw new Error(`API Error ${response.status}: ${formatApiErrorPayload(data, response.status)}`);
  const content = extractContent(data).trim();
  if (!content) throw new Error('空回复');
  return content;
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]) as Record<string, unknown>; } catch { return null; }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const randInt = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

// ---------- 小说打赏 ----------
export interface TipResult { amount: number; item: string; message: string; }

const TIP_ITEMS = ['小花花', '月票', '推荐票', '奶茶钱', '加更票', '小红包', '催更符'];

/** 角色给小说打赏：金额按设定/关系由模型决定，夹在 5..TIP_MAX；无 API/失败走随机兜底。 */
export async function generateCharacterTip(args: {
  apiConfig: APIConfig; char: CharacterProfile; user: UserProfile;
  book: NovelBook; chapter: NovelChapter; affection: number;
}): Promise<TipResult> {
  const { apiConfig, char, user, book, chapter, affection } = args;
  const fallback = (): TipResult => ({
    amount: clamp(randInt(10, 66) + Math.round((affection - 50) / 2), 5, TIP_MAX),
    item: TIP_ITEMS[randInt(0, TIP_ITEMS.length - 1)],
    message: ['写得好，赏了！', '催更催更，钱先到账', '这一章我喜欢，拿去买奶茶'][randInt(0, 2)],
  });
  const api = resolveDialogueApi(apiConfig, char);
  if (!hasApi(api)) return fallback();
  try {
    const messages = await ContextBuilder.buildCharacterRequest(
      { char, user, scene: 'apps.novel', instructions: '你在小说评论区给作者打赏虚拟兔子币。金额要符合你的性格、经济观和你们的关系：关系越好/越喜欢这章打赏越多，抠门或高冷的角色打赏少甚至只给个位数。只输出 JSON，不要解释。' },
      [{ role: 'user', content: `小说《${book.title}》${chapter.title}刚更新，你读完了，想打赏作者。你们当前亲密度约 ${affection}/100。\n本章节选：\n${chapter.text.slice(-1500)}\n\n只输出 JSON：{"amount":5到${TIP_MAX}的整数,"item":"打赏名目如月票/小花花","message":"打赏留言一句话，口语带情绪"}` }],
    );
    const parsed = parseJsonObject(await callLlm(api, messages as ApiMessage[], '小说打赏', char));
    if (parsed && typeof parsed.amount === 'number') {
      return {
        amount: clamp(Math.round(parsed.amount), 5, TIP_MAX),
        item: String(parsed.item || '打赏').slice(0, 12),
        message: String(parsed.message || '赏了！').slice(0, 120),
      };
    }
  } catch { /* 兜底 */ }
  return fallback();
}

const PASSERBY_NAMES = ['追更小能手', '夜猫子读者', '嗑糖专业户', '潜水员阿梨', '一口气读完', '催更大队长', '路过的书虫'];
const PASSERBY_TIP_MSGS = ['好看！小小意思', '作者加油，赏了', '催更！钱都给你了快写', '这一章封神，打赏走起', '攒了好久的币都给你'];

/** 路人读者打赏：模板生成，不耗 API。 */
export function generatePasserbyTip(): TipResult & { authorName: string } {
  return {
    authorName: PASSERBY_NAMES[randInt(0, PASSERBY_NAMES.length - 1)],
    amount: randInt(5, 66),
    item: TIP_ITEMS[randInt(0, TIP_ITEMS.length - 1)],
    message: PASSERBY_TIP_MSGS[randInt(0, PASSERBY_TIP_MSGS.length - 1)],
  };
}

/** 离线补评论时小概率附带打赏（同步随机，不耗 API）：成功返回金额并已入账。 */
export function maybeOfflineTip(args: { char: CharacterProfile; book: NovelBook; createdAt: number }): TipResult | null {
  if (!isNovelTipEnabled()) return null; // 打赏默认关闭（设置 → 聊天 → 小说打赏）
  if (Math.random() > 0.3) return null; // 30% 概率，克制
  const store = loadWallet();
  const amount = clamp(randInt(10, 88) + Math.round((affectionOf(store, args.char.id) - 50) / 2), 5, TIP_MAX);
  const item = TIP_ITEMS[randInt(0, TIP_ITEMS.length - 1)];
  applyTx(store, {
    kind: 'income', amount, label: '小说打赏',
    detail: `${args.char.name} 打赏《${args.book.title}》· ${item}`,
    charId: args.char.id, charName: args.char.name, bookId: args.book.id, createdAt: args.createdAt,
  });
  return { amount, item, message: '' };
}

// ---------- 送礼反应 ----------
export type GiftVerdict = 'accept' | 'refuse' | 'too_much' | 'too_little';

export interface GiftReaction {
  verdict: GiftVerdict;
  message: string;
  affectionDelta: number;
  /** 退还给用户的金额：拒绝=全额，太多了=退一部分，其余 0 */
  refundAmount: number;
}

function fallbackReaction(total: number): GiftReaction {
  if (total >= 500) {
    return Math.random() < 0.5
      ? { verdict: 'refuse', message: '这太贵重了，我不能收，你拿回去。', affectionDelta: 1, refundAmount: total }
      : { verdict: 'too_much', message: '你疯啦花这么多……下次不许了。退你一半，剩下的我收下。', affectionDelta: 8, refundAmount: Math.floor(total / 2) };
  }
  if (total <= 25) {
    return Math.random() < 0.5
      ? { verdict: 'too_little', message: '就这？……行吧，心意我领了。', affectionDelta: 1, refundAmount: 0 }
      : { verdict: 'accept', message: '谢谢，我很喜欢。', affectionDelta: 3, refundAmount: 0 };
  }
  return { verdict: 'accept', message: '哇，谢谢你，我收下了。', affectionDelta: randInt(3, 6), refundAmount: 0 };
}

/**
 * 送礼给角色：严格按角色设定判断接受/拒绝/太多了/太少了，
 * 影响亲密度加减与退款。无 API/失败走价格档规则兜底，不白屏。
 */
export async function generateGiftReaction(args: {
  apiConfig: APIConfig; char: CharacterProfile; user: UserProfile;
  gift: GiftItem; qty: number; total: number; affection: number; note?: string;
  /** 距角色生日天数（0=今天）；在提醒窗口内带生日语境并加亲密度加成 */
  birthdayDaysUntil?: number | null;
}): Promise<GiftReaction> {
  const { apiConfig, char, user, gift, qty, total, affection, note, birthdayDaysUntil } = args;
  const isBirthdayGift = typeof birthdayDaysUntil === 'number' && birthdayDaysUntil <= BIRTHDAY_WINDOW_DAYS;
  const withBirthdayBonus = (r: GiftReaction): GiftReaction => (
    isBirthdayGift && r.verdict !== 'refuse'
      ? { ...r, affectionDelta: clamp(r.affectionDelta + BIRTHDAY_AFFECTION_BONUS, -10, 20) }
      : r
  );
  const api = resolveDialogueApi(apiConfig, char);
  if (!hasApi(api)) return withBirthdayBonus(fallbackReaction(total));
  try {
    const messages = await ContextBuilder.buildCharacterRequest(
      { char, user, scene: 'apps.bank', instructions: [
        '对方送你一份虚拟礼物，你要严格按你的性格、经济观、喜好和你们的关系反应，不要无条件开心接受。',
        '四种结果选一：accept=欣然接受；refuse=拒绝（太贵重/不喜欢/关系没到那份上/性格使然）；too_much=觉得太多了不好意思，收下一部分退一部分；too_little=觉得太少了/敷衍，有点小失望或吐槽。',
        '亲密度变化 affectionDelta：接受 +3~+8，太多了 +5~+10，太少了 -2~+2，拒绝 -3~+2（看语气）。',
        ...(isBirthdayGift ? [`这份礼物是生日礼物：${birthdayDaysUntil === 0 ? '今天就是你的生日' : `还有 ${birthdayDaysUntil} 天就是你的生日，对方提前送的`}。反应里要带生日语境（惊喜/感动/别扭都按性格来），记住对方记得你的生日。`] : []),
        '只输出 JSON，不要解释。',
      ].join('\n') },
      [{ role: 'user', content: `${user.name || '对方'} 送你：${gift.emoji} ${gift.name} ×${qty}，价值 ${total} 兔子币（普通礼物约20-90，贵重礼物500以上）。你们当前亲密度约 ${affection}/100。${note ? `附言：「${note}」` : ''}\n\n只输出 JSON：{"verdict":"accept|refuse|too_much|too_little","message":"你的反应，一到两句口语，符合性格","affectionDelta":整数,"refundRatio":0到1的小数，拒绝填1，太多了填退还比例，其余填0}` }],
    );
    const parsed = parseJsonObject(await callLlm(api, messages as ApiMessage[], '送礼反应', char));
    if (parsed && typeof parsed.verdict === 'string') {
      const verdict = (['accept', 'refuse', 'too_much', 'too_little'].includes(parsed.verdict) ? parsed.verdict : 'accept') as GiftVerdict;
      const ratio = verdict === 'refuse' ? 1
        : verdict === 'too_much' ? clamp(typeof parsed.refundRatio === 'number' ? parsed.refundRatio : 0.5, 0.1, 0.9)
        : 0;
      return withBirthdayBonus({
        verdict,
        message: String(parsed.message || '谢谢你。').slice(0, 200),
        affectionDelta: clamp(Math.round(typeof parsed.affectionDelta === 'number' ? parsed.affectionDelta : 3), -10, 15),
        refundAmount: Math.round(total * ratio),
      });
    }
  } catch { /* 兜底 */ }
  return withBirthdayBonus(fallbackReaction(total));
}

// ---------- 购物车：叫他买 ----------
export interface CartDecision {
  decision: 'buy_all' | 'buy_some' | 'refuse';
  /** buy_some 时买的 giftId 列表 */
  giftIds: string[];
  message: string;
  affectionDelta: number;
}

/** 叫角色帮买购物车：按设定决定买不买/买几样。无 API 走规则兜底。 */
export async function generateCartDecision(args: {
  apiConfig: APIConfig; char: CharacterProfile; user: UserProfile;
  items: OrderItem[]; total: number; affection: number;
}): Promise<CartDecision> {
  const { apiConfig, char, user, items, total, affection } = args;
  const fallback = (): CartDecision => {
    if (total > 600 && affection < 70) return { decision: 'refuse', giftIds: [], message: '这么贵？你自己买吧，我可不当冤大头。', affectionDelta: -1 };
    if (total > 300) return { decision: 'buy_some', giftIds: items.slice(0, Math.max(1, Math.ceil(items.length / 2))).map(i => i.giftId), message: '行吧，先给你买这几样，剩下的下次再说。', affectionDelta: 3 };
    return { decision: 'buy_all', giftIds: items.map(i => i.giftId), message: '买了买了，拿去吧，别乱花了。', affectionDelta: 4 };
  };
  const api = resolveDialogueApi(apiConfig, char);
  if (!hasApi(api)) return fallback();
  try {
    const list = items.map(i => `${i.emoji}${i.name}×${i.qty}（${i.price * i.qty}币，id=${i.giftId}）`).join('、');
    const messages = await ContextBuilder.buildCharacterRequest(
      { char, user, scene: 'apps.bank', instructions: [
        '对方把购物车发给你，撒娇/请求你帮他买单（虚拟兔子币）。严格按你的性格、经济观和你们的关系决定，不要无条件全买。',
        '三种结果：buy_all=全买；buy_some=只买其中几样（挑你觉得值的/他真需要的）；refuse=拒绝（太贵/没必要/性格使然）。',
        '只输出 JSON，不要解释。',
      ].join('\n') },
      [{ role: 'user', content: `购物车：${list}，总价 ${total} 兔子币。你们当前亲密度约 ${affection}/100。\n\n只输出 JSON：{"decision":"buy_all|buy_some|refuse","giftIds":["buy_some时买的id"],"message":"你的回复一到两句口语","affectionDelta":-5到8的整数}` }],
    );
    const parsed = parseJsonObject(await callLlm(api, messages as ApiMessage[], '购物车叫他买', char));
    if (parsed && typeof parsed.decision === 'string') {
      const decision = (['buy_all', 'buy_some', 'refuse'].includes(parsed.decision) ? parsed.decision : 'refuse') as CartDecision['decision'];
      const validIds = new Set(items.map(i => i.giftId));
      const giftIds = Array.isArray(parsed.giftIds)
        ? parsed.giftIds.map(String).filter(id => validIds.has(id))
        : [];
      return {
        decision,
        giftIds: decision === 'buy_all' ? items.map(i => i.giftId) : giftIds,
        message: String(parsed.message || '……').slice(0, 200),
        affectionDelta: clamp(Math.round(typeof parsed.affectionDelta === 'number' ? parsed.affectionDelta : 0), -10, 15),
      };
    }
  } catch { /* 兜底 */ }
  return fallback();
}

/** 角色主动送礼（离线补生成小概率）：同步模板，不耗 API；已记订单+待写记忆。 */
export function maybeProactiveGift(args: { char: CharacterProfile; createdAt: number }): ShopOrder | null {
  if (Math.random() > 0.2) return null; // 20% 概率，克制
  const store = loadWallet();
  const affordable = GIFT_CATALOG.filter(g => g.price <= 128);
  const gift = affordable[randInt(0, affordable.length - 1)];
  const messages = [
    `路过看到这个${gift.name}，觉得适合你，就买了。`,
    `给你买了个${gift.name}，不许说不要。`,
    `想你了，送你${gift.name}，收好。`,
  ];
  const order: ShopOrder = {
    id: novelId('ord'),
    items: [{ giftId: gift.id, name: gift.name, emoji: gift.emoji, price: gift.price, qty: 1 }],
    total: gift.price, payer: 'character', recipient: 'user',
    charId: args.char.id, charName: args.char.name, status: 'paid',
    reaction: messages[randInt(0, messages.length - 1)],
    affectionDelta: 2, createdAt: args.createdAt,
  };
  store.orders.unshift(order);
  addAffection(store, args.char.id, 2);
  store.pendingMemories.push({
    charId: args.char.id,
    summary: `我主动给对方买了${gift.emoji}${gift.name}送过去，对方应该会开心。`,
    mood: 'gift', createdAt: args.createdAt,
  });
  saveWallet(store);
  return order;
}
