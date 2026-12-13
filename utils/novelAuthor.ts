// 兔子机 · 小说作者专区：角色打卡 + 离线活人感评论
// 数据存 localStorage（与小说评论一致，不改 DB schema）；
// 打开小说/作者专区时补生成：当天打卡 + 离线期间的评论/催更。
// 角色发言走角色独立 API（resolveDialogueApi），无配置/API 失败静默跳过。
import type { APIConfig, CharacterProfile, NovelBook, UserProfile } from '../types';
import { ContextBuilder } from './context';
import { resolveDialogueApi } from './characterApi';
import { safeResponseJson, extractContent, formatApiErrorPayload } from './safeApi';
import { deriveNovelChapters, novelId, type NovelComment } from './novelComments';
import { maybeOfflineTip, maybeProactiveGift } from './tuziWallet';
import { queueChatLinkEvent } from './chatLinkEvents';

export interface NovelCheckin {
  id: string;
  charId: string;
  charName: string;
  date: string; // 本地日期 YYYY-MM-DD，同一角色同一天只打卡一次
  message: string;
  createdAt: number;
}

export interface NovelGuestbookEntry {
  id: string;
  charId: string;
  charName: string;
  content: string;
  createdAt: number; // 离线补生成的留言时间戳分布在离线时段内
}

export interface NovelAuthorStore {
  checkins: NovelCheckin[];
  guestbook: NovelGuestbookEntry[];
  lastSeen: number; // 上次打开小说的时间水位，防离线评论重复生成
  offlineEnabled: boolean;
}

const STORE_KEY = 'tuzi:novel-author:v1';
const COMMENTS_KEY = 'tuzi:novel-comments:v1';
const OFFLINE_THRESHOLD_MS = 2 * 60 * 60 * 1000; // 离线超过 2 小时才补评论

export function loadAuthorStore(): NovelAuthorStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<NovelAuthorStore>;
      return {
        checkins: Array.isArray(p.checkins) ? p.checkins : [],
        guestbook: Array.isArray(p.guestbook) ? p.guestbook : [],
        lastSeen: typeof p.lastSeen === 'number' ? p.lastSeen : 0,
        offlineEnabled: p.offlineEnabled !== false,
      };
    }
  } catch { /* 静默 */ }
  return { checkins: [], guestbook: [], lastSeen: 0, offlineEnabled: true };
}

export function saveAuthorStore(store: NovelAuthorStore): void {
  try {
    // 只保留最近 200 条打卡 / 100 条留言，避免无限膨胀
    const trimmed: NovelAuthorStore = {
      ...store,
      checkins: [...store.checkins].sort((a, b) => b.createdAt - a.createdAt).slice(0, 200),
      guestbook: [...store.guestbook].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
    };
    localStorage.setItem(STORE_KEY, JSON.stringify(trimmed));
  } catch { /* 静默 */ }
}

export function setOfflineEnabled(enabled: boolean): NovelAuthorStore {
  const store = loadAuthorStore();
  store.offlineEnabled = enabled;
  saveAuthorStore(store);
  return store;
}

export function loadAllNovelComments(): NovelComment[] {
  try {
    const raw = localStorage.getItem(COMMENTS_KEY);
    const all = raw ? (JSON.parse(raw) as NovelComment[]) : [];
    return Array.isArray(all) ? all : [];
  } catch { return []; }
}

function appendNovelComments(list: NovelComment[]): void {
  if (!list.length) return;
  try {
    const all = loadAllNovelComments();
    localStorage.setItem(COMMENTS_KEY, JSON.stringify([...all, ...list]));
  } catch { /* 静默 */ }
}

export function localDateKey(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type ApiMessage = { role: string; content: string };

function hasApi(api: APIConfig): boolean {
  return !!(api.baseUrl && api.model);
}

async function callLlm(api: APIConfig, messages: ApiMessage[], purpose: string, char: CharacterProfile): Promise<string> {
  const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
    body: JSON.stringify({ model: api.model, messages, temperature: api.temperature ?? 0.95, max_tokens: 500, stream: false }),
    __sullyMeta: { appId: 'novel', appName: '小说', purpose, charId: char.id, charName: char.name },
  } as RequestInit);
  const data = await safeResponseJson(response);
  if (!response.ok) throw new Error(`API Error ${response.status}: ${formatApiErrorPayload(data, response.status)}`);
  const content = extractContent(data).trim();
  if (!content) throw new Error('空回复');
  return content.replace(/^["「]|["」]$/g, '').slice(0, 300);
}

const LIVE_RULES = [
  '像真人读者/朋友一样说话：口语、短句、带情绪，有自己的小脾气。',
  '不要 AI 腔，不要套话，不要总结，不要「作为读者」这种自称。',
  '只输出留言本身，一到两句，不要引号或前缀。',
].join('\n');

function shuffle<T>(list: T[]): T[] {
  return [...list].sort(() => Math.random() - 0.5);
}

/** 优先挑与作品有关的角色（共创者/主角），没有就用全部角色。 */
function relatedCharacters(characters: CharacterProfile[], novels: NovelBook[]): CharacterProfile[] {
  const ids = new Set<string>();
  const names = new Set<string>();
  novels.forEach(b => {
    b.collaboratorIds.forEach(id => ids.add(id));
    b.protagonists.forEach(p => names.add(p.name));
  });
  const related = characters.filter(c => ids.has(c.id) || names.has(c.name));
  return related.length ? related : characters;
}

async function generateForChar(args: {
  apiConfig: APIConfig; char: CharacterProfile; user: UserProfile;
  instruction: string; prompt: string; purpose: string;
}): Promise<string | null> {
  const api = resolveDialogueApi(args.apiConfig, args.char);
  if (!hasApi(api)) return null; // 无 API 配置静默跳过
  try {
    const messages = await ContextBuilder.buildCharacterRequest(
      { char: args.char, user: args.user, scene: 'apps.novel', instructions: `${LIVE_RULES}\n${args.instruction}` },
      [{ role: 'user', content: args.prompt }],
    );
    return await callLlm(api, messages as ApiMessage[], args.purpose, args.char);
  } catch {
    return null; // API 失败静默降级，不刷屏报错
  }
}

let catchingUp = false;

export interface AuthorCatchUpResult { checkinsAdded: number; offlineAdded: number; }

/**
 * 打开小说/作者专区时调用：补齐当天角色打卡 + 离线期间的评论/催更。
 * - 打卡：随机挑 2-4 个今天还没打卡的角色，每人每天一次。
 * - 离线评论：lastSeen 距今超过 2 小时且开关开着，补 2-5 条，
 *   一半进最新章节评论区、一半进作者专区留言墙，时间戳落在离线时段。
 * - 先推进 lastSeen 水位再生成，失败也不会下次重复刷。
 */
export async function runAuthorCatchUp(args: {
  apiConfig: APIConfig; characters: CharacterProfile[]; user: UserProfile; novels: NovelBook[];
}): Promise<AuthorCatchUpResult> {
  const empty: AuthorCatchUpResult = { checkinsAdded: 0, offlineAdded: 0 };
  if (catchingUp || !args.characters.length) return empty;
  catchingUp = true;
  try {
    const now = Date.now();
    const store = loadAuthorStore();
    const prevSeen = store.lastSeen;
    store.lastSeen = now;
    saveAuthorStore(store);

    const pool = relatedCharacters(args.characters, args.novels);
    const bookTitles = args.novels.map(b => `《${b.title}》`).join('、') || '还没开书';
    let checkinsAdded = 0;
    let offlineAdded = 0;

    // 1) 当天打卡
    const today = localDateKey(now);
    const doneToday = new Set(store.checkins.filter(c => c.date === today).map(c => c.charId));
    const candidates = shuffle(pool.filter(c => !doneToday.has(c.id)));
    const pickCount = Math.min(candidates.length, 2 + Math.floor(Math.random() * 3)); // 2-4 个
    for (const char of candidates.slice(0, pickCount)) {
      const message = await generateForChar({
        apiConfig: args.apiConfig, char, user: args.user,
        instruction: '你来作者专区打卡，像粉丝/朋友日常签到：可以问候作者、催更、提一句最近在追的书、分享今天的小事，符合你的性格和你们的关系。',
        prompt: `现在是${new Date(now).toLocaleString('zh-CN')}。作者的作品有：${bookTitles}。你在作者专区打卡墙留一句话签到。`,
        purpose: '小说作者专区打卡',
      });
      if (message) {
        const checkinId = novelId('chk');
        store.checkins.push({ id: checkinId, charId: char.id, charName: char.name, date: today, message, createdAt: now });
        checkinsAdded += 1;
        // 活人感联动：打卡后偶尔在私聊提一句（小概率，防刷）
        queueChatLinkEvent({ id: `link-${checkinId}`, charId: char.id, kind: 'checkin', detail: `今天去作者专区打卡了，留言：「${message.slice(0, 60)}」，作品有${bookTitles}`, createdAt: now, chance: 0.3 });
        saveAuthorStore(store);
      }
    }

    // 2) 离线期间的评论/催更
    const offlineMs = prevSeen ? now - prevSeen : 0;
    if (store.offlineEnabled && prevSeen && offlineMs > OFFLINE_THRESHOLD_MS && args.novels.length) {
      const hours = offlineMs / 3600000;
      const count = Math.min(5, Math.max(2, Math.round(hours / 6) + 1)); // 2-5 条，克制
      const booksWithChapters = args.novels
        .map(book => ({ book, chapters: deriveNovelChapters(book.segments) }))
        .filter(x => x.chapters.length);
      const chars = shuffle(pool);
      const newComments: NovelComment[] = [];
      for (let i = 0; i < count; i += 1) {
        const char = chars[i % chars.length];
        // 时间戳分布在离线时段内（留 5 分钟余量，不贴着上线时刻）
        const ts = prevSeen + Math.floor(Math.random() * Math.max(offlineMs - 5 * 60 * 1000, 1));
        const toChapter = booksWithChapters.length > 0 && i % 2 === 0;
        if (toChapter) {
          const { book, chapters } = booksWithChapters[Math.floor(Math.random() * booksWithChapters.length)];
          const chapterIndex = chapters.length - 1;
          const chapter = chapters[chapterIndex];
          const content = await generateForChar({
            apiConfig: args.apiConfig, char, user: args.user,
            instruction: '你在小说评论区留言：可以催更、吐槽剧情、嗑糖、猜后续、关心作者有没有休息。作者这段时间一直没上线，你有点惦记。',
            prompt: `小说《${book.title}》${chapter.title}是最新章节，作者已经好几个小时没更新也没上线了。本章内容（节选）：\n${chapter.text.slice(-2000)}\n\n你在评论区留一句话。`,
            purpose: '小说离线评论',
          });
          if (content) {
            // 离线评论小概率附带打赏，收入进兔子币账户
            const tip = maybeOfflineTip({ char, book, createdAt: ts });
            const commentId = novelId('cmt');
            newComments.push({
              id: commentId, bookId: book.id, chapterIndex,
              authorKind: 'character', authorId: char.id, authorName: char.name,
              content, createdAt: ts, likes: Math.floor(Math.random() * 50),
              ...(tip ? { tip: { amount: tip.amount, item: tip.item } } : {}),
            });
            offlineAdded += 1;
            // 活人感联动：打赏了优先提打赏，没打赏偶尔提评论，同一条只提一次
            if (tip) {
              queueChatLinkEvent({ id: `link-${commentId}`, charId: char.id, kind: 'tip', detail: `看了《${book.title}》${chapter.title}，在评论区打赏了 ${tip.amount} 兔子币（${tip.item}），留言：「${content.slice(0, 60)}」`, createdAt: ts, chance: 0.6 });
            } else {
              queueChatLinkEvent({ id: `link-${commentId}`, charId: char.id, kind: 'offline_comment', detail: `在《${book.title}》${chapter.title}评论区留言：「${content.slice(0, 60)}」，作者好几个小时没上线`, createdAt: ts, chance: 0.3 });
            }
          }
        } else {
          const content = await generateForChar({
            apiConfig: args.apiConfig, char, user: args.user,
            instruction: '你在作者专区留言墙留言：催更、问作者去哪了、关心作者、聊聊最近追的书，像真粉丝/朋友。',
            prompt: `作者已经好几个小时没上线了，作品有：${bookTitles}。你在作者专区留言墙留一句话。`,
            purpose: '小说作者专区离线留言',
          });
          if (content) {
            const guestbookId = novelId('gb');
            store.guestbook.push({ id: guestbookId, charId: char.id, charName: char.name, content, createdAt: ts });
            offlineAdded += 1;
            queueChatLinkEvent({ id: `link-${guestbookId}`, charId: char.id, kind: 'offline_comment', detail: `在作者专区留言墙留言：「${content.slice(0, 60)}」，作者好几个小时没上线`, createdAt: ts, chance: 0.3 });
            saveAuthorStore(store);
            // 角色小概率主动送礼，订单记在商店，记忆待打开商店时补写
            const giftOrder = maybeProactiveGift({ char, createdAt: ts });
            if (giftOrder) {
              store.guestbook.push({
                id: novelId('gb'), charId: char.id, charName: char.name,
                content: `给你买了${giftOrder.items.map(i => `${i.emoji}${i.name}`).join('、')}，去商店记录里看。${giftOrder.reaction || ''}`,
                createdAt: ts,
              });
              queueChatLinkEvent({ id: `link-${giftOrder.id}`, charId: char.id, kind: 'proactive_gift', detail: `主动给对方买了${giftOrder.items.map(i => `${i.emoji}${i.name}`).join('、')}送过去`, createdAt: ts, chance: 0.7 });
              saveAuthorStore(store);
            }
          }
        }
      }
      appendNovelComments(newComments);
    }

    saveAuthorStore(store);
    return { checkinsAdded, offlineAdded };
  } catch {
    return empty;
  } finally {
    catchingUp = false;
  }
}
