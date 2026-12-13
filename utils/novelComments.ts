// 兔子机 · 小说评论区与大纲生成
// 评论存 localStorage（不改 DB schema、不动 NovelBook 结构）；
// 角色评论走角色独立 API，路人评论走全局 API。
import type { APIConfig, CharacterProfile, NovelBook, NovelSegment, UserProfile } from '../types';
import { ContextBuilder } from './context';
import { resolveDialogueApi } from './characterApi';
import { safeResponseJson, extractContent, formatApiErrorPayload } from './safeApi';

export interface NovelComment {
  id: string;
  bookId: string;
  chapterIndex: number;
  authorKind: 'character' | 'passerby' | 'user';
  authorId: string;
  authorName: string;
  content: string;
  replyToId?: string;
  createdAt: number;
  likes: number;
  /** 打赏记录（兔子币），有则评论区显示打赏徽章 */
  tip?: { amount: number; item: string };
}

const STORE_KEY = 'tuzi:novel-comments:v1';
const PROGRESS_KEY = 'tuzi:novel-progress:v1';

export function novelId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function loadNovelComments(bookId: string): NovelComment[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const all = JSON.parse(raw) as NovelComment[];
    return Array.isArray(all) ? all.filter(c => c.bookId === bookId) : [];
  } catch { return []; }
}

export function saveNovelComments(bookId: string, comments: NovelComment[]): void {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const all = raw ? (JSON.parse(raw) as NovelComment[]) : [];
    const rest = Array.isArray(all) ? all.filter(c => c.bookId !== bookId) : [];
    localStorage.setItem(STORE_KEY, JSON.stringify([...rest, ...comments]));
  } catch { /* 存储不可用时静默 */ }
}

export function loadNovelProgress(bookId: string): number {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    return typeof map[bookId] === 'number' ? map[bookId] : 0;
  } catch { return 0; }
}

export function saveNovelProgress(bookId: string, chapterIndex: number): void {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    map[bookId] = chapterIndex;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch { /* 静默 */ }
}

export interface NovelChapter { title: string; text: string; summary: string; }

/** 与 NovelWriter 相同的章节切分：chapter_summary 段落为一章的结束标记；
 *  未归档的尾部正文作为「连载中」最后一章。 */
export function deriveNovelChapters(segments: NovelSegment[]): NovelChapter[] {
  const chapters: NovelChapter[] = [];
  let start = 0;
  segments.forEach((s, i) => {
    if (s.focus === 'chapter_summary') {
      const text = segments.slice(start, i).filter(x => x.type === 'story').map(x => x.content).join('\n\n');
      chapters.push({ title: `第 ${chapters.length + 1} 章`, text, summary: s.content });
      start = i + 1;
    }
  });
  const tail = segments.slice(start).filter(x => x.type === 'story').map(x => x.content).join('\n\n');
  if (tail.trim()) chapters.push({ title: `第 ${chapters.length + 1} 章（连载中）`, text: tail, summary: '' });
  return chapters;
}

type ApiMessage = { role: string; content: string };

async function callLlm(api: APIConfig, messages: ApiMessage[], purpose: string, char?: CharacterProfile): Promise<string> {
  if (!api.baseUrl || !api.model) throw new Error('还没有配置 API：请先在「设置」里填全局 API，或给角色设置独立 API');
  const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
    body: JSON.stringify({ model: api.model, messages, temperature: api.temperature ?? 0.9, max_tokens: 4000, stream: false }),
    __sullyMeta: { appId: 'novel', appName: '小说', purpose, ...(char ? { charId: char.id, charName: char.name } : {}) },
  } as RequestInit);
  const data = await safeResponseJson(response);
  if (!response.ok) throw new Error(`API Error ${response.status}: ${formatApiErrorPayload(data, response.status)}`);
  const content = extractContent(data).trim();
  if (!content) throw new Error('模型返回了空回复，请重试');
  return content;
}

const COMMENT_RULES = [
  '你在小说评论区留言，像晋江/番茄的真读者一样。',
  '口语、短句、带情绪，可以催更、吐槽、嗑糖、猜剧情、为角色打抱不平。',
  '不要 AI 腔，不要「这章写得真好，情节跌宕起伏」这种套话，不要总结全文。',
  '只输出评论本身，一到三句，不要加引号或前缀。',
].join('\n');

/** 一个角色读完本章后发一条评论（走角色独立 API，带角色设定与记忆）。 */
export async function generateCharacterComment(args: {
  apiConfig: APIConfig; char: CharacterProfile; user: UserProfile;
  book: NovelBook; chapter: NovelChapter; chapterIndex: number;
}): Promise<string> {
  const { apiConfig, char, user, book, chapter, chapterIndex } = args;
  const isProtagonist = book.protagonists.some(p => p.name === char.name);
  const messages = await ContextBuilder.buildCharacterRequest(
    { char, user, scene: 'apps.novel', instructions: COMMENT_RULES },
    [{ role: 'user', content: `小说《${book.title}》${chapter.title}（第${chapterIndex + 1}章）刚更新，你读完了。${isProtagonist ? '你还是这本书的主角之一，看到自己被写成这样，你有话说。' : ''}\n\n本章内容（节选）：\n${chapter.text.slice(-3000)}\n\n在评论区留一句话。` }],
  );
  return callLlm(resolveDialogueApi(apiConfig, char), messages as ApiMessage[], '小说角色评论', char);
}

/** AI 路人读者评论（走全局 API），一次生成多条不同口吻。 */
export async function generatePasserbyComments(args: {
  apiConfig: APIConfig; book: NovelBook; chapter: NovelChapter; count?: number;
}): Promise<{ authorName: string; content: string }[]> {
  const { apiConfig, book, chapter } = args;
  const count = args.count ?? 4;
  const raw = await callLlm(apiConfig, [
    { role: 'system', content: COMMENT_RULES },
    { role: 'user', content: `小说《${book.title}》${chapter.title}更新了。生成 ${count} 条不同路人读者的评论：网名各不相同、口吻各异，有催更的、有吐槽的、有嗑到的、有猜后续的。只输出 JSON 数组：[{"authorName":"网名","content":"评论"}]\n\n本章内容（节选）：\n${chapter.text.slice(-3000)}` },
  ], '小说路人评论');
  const match = raw.match(/\[[\s\S]*\]/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { authorName?: string; content?: string }[];
      const list = parsed.filter(p => p.content).map(p => ({ authorName: String(p.authorName || '路人读者').slice(0, 20), content: String(p.content).slice(0, 300) }));
      if (list.length) return list;
    } catch { /* 兜底 */ }
  }
  return [{ authorName: '路人读者', content: raw.slice(0, 200) }];
}

/** 用户回复某条评论后，原评论角色回一句。 */
export async function generateCommentReply(args: {
  apiConfig: APIConfig; char: CharacterProfile; user: UserProfile;
  book: NovelBook; chapter: NovelChapter; original: string; userReply: string;
}): Promise<string> {
  const { apiConfig, char, user, book, chapter, original, userReply } = args;
  const messages = await ContextBuilder.buildCharacterRequest(
    { char, user, scene: 'apps.novel', instructions: COMMENT_RULES },
    [{ role: 'user', content: `你在小说《${book.title}》${chapter.title}评论区留了言：「${original}」\n作者/读者回复你：「${userReply}」\n你回一句，口语短句，符合你的性格。` }],
  );
  return callLlm(resolveDialogueApi(apiConfig, char), messages as ApiMessage[], '小说评论回复', char);
}

export interface NovelOutline {
  title: string; summary: string; worldSetting: string;
  protagonists: { name: string; role: string; description: string }[];
  outline: string;
}

/** 给想法/梗概（可带主角角色）生成书名、简介、世界观、人物与章节大纲。 */
export async function generateNovelOutline(args: {
  apiConfig: APIConfig; idea: string; leadChar?: CharacterProfile | null; user: UserProfile;
}): Promise<NovelOutline> {
  const { apiConfig, idea, leadChar, user } = args;
  const lead = leadChar ? `主角用现有角色「${leadChar.name}」，设定如下，不要改人设：\n${(leadChar.systemPrompt || leadChar.description || '').slice(0, 1500)}` : '主角和配角由你新 invent，人物要立体、名字好听。';
  const messages: ApiMessage[] = [
    { role: 'system', content: '你是网文编辑，帮作者把想法变成一本能连载的小说。书名要像番茄/晋江的爆款书名，简介有钩子，大纲按章推进、每章有冲突和钩子。只输出 JSON。' },
    { role: 'user', content: `想法/梗概：${idea}\n${lead}\n读者是「${user.name || '用户'}」。\n只输出 JSON 对象：{"title":"书名","summary":"一句话简介+看点","worldSetting":"世界观设定","protagonists":[{"name":"姓名","role":"主角/配角/反派","description":"人物设定"}],"outline":"前十章大纲，每章一行：第X章 标题——发生什么，章末钩子"}` },
  ];
  const api = leadChar ? resolveDialogueApi(apiConfig, leadChar) : apiConfig;
  const raw = await callLlm(api, messages, '小说大纲生成', leadChar || undefined);
  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const p = JSON.parse(match[0]) as Partial<NovelOutline>;
      if (p.title) return {
        title: String(p.title).slice(0, 60),
        summary: String(p.summary || ''),
        worldSetting: String(p.worldSetting || ''),
        protagonists: Array.isArray(p.protagonists) ? p.protagonists.filter(x => x && x.name).map(x => ({ name: String(x.name), role: String(x.role || '配角'), description: String(x.description || '') })) : [],
        outline: String(p.outline || ''),
      };
    } catch { /* 兜底 */ }
  }
  return { title: idea.slice(0, 20) || '未命名小说', summary: raw.slice(0, 300), worldSetting: '', protagonists: [], outline: raw };
}
