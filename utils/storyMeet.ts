// 兔子机 · 剧情见面核心逻辑
// 玩法参考 doremy-float-phone 的剧情见面（动态邀请卡片 / 剧情分页分支 / 摘要进记忆），
// 代码为在 SullyOS 结构下重新实现，未复制 float 源码。
import type { APIConfig, CharacterProfile, UserProfile} from '../types';
import { ContextBuilder} from './context';
import { resolveDialogueApi} from './characterApi';
import { safeResponseJson, extractContent, formatApiErrorPayload} from './safeApi';
import { DB} from './db';

export interface StoryMeetInvite {
id: string;
charId: string;
place: string;
timeText: string;
message: string;
createdAt: number;
status: 'pending' | 'accepted' | 'declined';
}

export interface StoryMeetTurn {
id: string;
role: 'user' | 'assistant' | 'narrator';
content: string;
createdAt: number;
}

export interface StoryMeetSession {
id: string;
charId: string;
title: string;
place: string;
timeText: string;
inviteMessage?: string;
/** 分支来源：从哪条存档的哪个节点分出来的 */
parentSessionId?: string;
branchFromTurnId?: string;
turns: StoryMeetTurn[];
createdAt: number;
updatedAt: number;
endedAt?: number;
summary?: string;
}

interface StoryMeetStore {
invites: StoryMeetInvite[];
sessions: StoryMeetSession[];
}

const STORE_KEY = 'tuzi:story-meet:v1';

export const STORY_MEET_SCENES = ['咖啡馆', '公园长椅', '家里', '逛街', '书店', '海边', '夜市', '车站'] as const;

export function storyMeetId(): string {
return typeof crypto!== 'undefined' && 'randomUUID' in crypto
? crypto.randomUUID()
: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadStoryMeetStore(): StoryMeetStore {
try {
const raw = localStorage.getItem(STORE_KEY);
if (!raw) return { invites: [], sessions: []};
const parsed = JSON.parse(raw) as Partial<StoryMeetStore>;
return {
invites: Array.isArray(parsed.invites)? parsed.invites: [],
sessions: Array.isArray(parsed.sessions)? parsed.sessions: [],
};
} catch {
return { invites: [], sessions: []};
}
}

export function saveStoryMeetStore(store: StoryMeetStore): void {
try {
localStorage.setItem(STORE_KEY, JSON.stringify(store));
} catch {
// localStorage 满/不可用时静默失败，界面仍可用本次会话
}
}

type ApiMessage = { role: string; content: string};

async function callStoryMeetLlm(
apiConfig: APIConfig,
char: CharacterProfile,
messages: ApiMessage[],
purpose: string,
): Promise<string> {
const api = resolveDialogueApi(apiConfig, char);
if (!api.baseUrl ||!api.model) {
throw new Error('还没有配置 API：请先在「设置」里填全局 API，或给该角色设置独立 API');
}
const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
method: 'POST',
headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}`},
body: JSON.stringify({
model: api.model,
messages,
temperature: api.temperature?? 0.85,
max_tokens: 8000,
stream: false,
}),
__sullyMeta: { appId: 'date', appName: '剧情见面', charId: char.id, charName: char.name, purpose},
} as RequestInit);
const data = await safeResponseJson(response);
if (!response.ok) {
throw new Error(`API Error ${response.status}: ${formatApiErrorPayload(data, response.status)}`);
}
const content = extractContent(data).trim();
if (!content) throw new Error('模型返回了空回复，请重试或检查渠道/模型设置');
return content;
}

/** 最近线上私聊摘录，让线下见面知道线上聊过什么（记忆互通 · 读）。 */
async function recentOnlineChatContext(charId: string, charName: string, userName: string): Promise<string> {
try {
const all = await DB.getMessagesByCharId(charId);
const online = all
.filter(m => m.type === 'text' && m.metadata?.source!== 'date' && m.metadata?.source!== 'story_meet')
.sort((a, b) => a.timestamp - b.timestamp)
.slice(-16);
if (!online.length) return '';
const lines = online.map(m => `${m.role === 'user'? userName: charName}：${String(m.content).slice(0, 200)}`);
return `\n\n\n${lines.join('\n')}`;
} catch {
return '';
}
}

const STORY_RULES = [
'现在是线下见面剧情模式（酒馆式长文本角色扮演），不是线上聊天。',
'你和用户在同一物理空间面对面。回复是一整段剧情文本：场景描写 + 你的动作/表情/心理 + 对话，篇幅充实（约 300-800 字），不要拆成聊天短句，不要用微信式气泡语气。',
'动作描写用 *星号* 包裹或自然融入叙述均可；对话用中文引号。只写你自己的言行和环境，不要替用户说话、不要决定用户的动作，结尾留出让用户接话的空间。',
'保持角色性格与你们的关系、记忆一致；线上聊过的事、以前见面的事你都记得。',
].join('\n');

/** 生成一条剧情回复（开场 / 接话 / 继续写共用）。 */
export async function generateStoryMeetReply(args: {
apiConfig: APIConfig;
char: CharacterProfile;
user: UserProfile;
session: StoryMeetSession;
/** 本轮用户输入；开场时传空，continue 时传特殊指令 */
userInput?: string;
mode: 'opening' | 'reply' | 'continue';
}): Promise<string> {
const { apiConfig, char, user, session, userInput, mode} = args;
const online = await recentOnlineChatContext(char.id, char.name, user.name || '用户');
const sceneLine = `地点：${session.place}；时间：${session.timeText}。${session.inviteMessage? `邀请原话：「${session.inviteMessage}」`: ''}`;
const history: ApiMessage[] = session.turns
.filter(t => t.role!== 'narrator')
.slice(-30)
.map(t => ({ role: t.role, content: t.content}));
const instruction =
mode === 'opening'
? `（剧情开场：描写你到达/等待的场景、看到用户时的反应，并自然开口。不要替用户描写言行。）`
: mode === 'continue'
? `（继续剧情：顺着上一段往下写，不要重复已经写过的内容。）`
: (userInput || '');
const messages = await ContextBuilder.buildCharacterRequest(
{
char,
user,
scene: 'offline.date',
instructions: `${STORY_RULES}\n${sceneLine}${online}`,
},
[...history, { role: 'user', content: instruction}],
);
return callStoryMeetLlm(apiConfig, char, messages as ApiMessage[], mode === 'opening'? '剧情见面开场': '剧情见面');
}

/** 角色主动邀请：按性格与记忆生成一张邀请卡（地点/时间/一句话）。 */
export async function generateStoryMeetInvite(args: {
apiConfig: APIConfig;
char: CharacterProfile;
user: UserProfile;
}): Promise<Omit<StoryMeetInvite, 'id' | 'charId' | 'createdAt' | 'status'>> {
const { apiConfig, char, user} = args;
const online = await recentOnlineChatContext(char.id, char.name, user.name || '用户');
const messages = await ContextBuilder.buildCharacterRequest(
{
char,
user,
scene: 'offline.date',
instructions: `你想邀请用户线下见面。结合你的性格和你们最近聊的内容，定一个具体地点和时间。${online}`,
},
[{
role: 'user',
content: '请只输出一个 JSON 对象，不要任何其他文字：{"place":"地点","timeText":"时间，如：明天下午三点","message":"邀请的话，一到两句，符合你的性格"}',
}],
);
const raw = await callStoryMeetLlm(apiConfig, char, messages as ApiMessage[], '剧情见面邀请');
const match = raw.match(/\{[\s\S]*\}/);
if (match) {
try {
const parsed = JSON.parse(match[0]) as { place?: string; timeText?: string; message?: string};
if (parsed.place && parsed.message) {
return {
place: String(parsed.place).slice(0, 40),
timeText: String(parsed.timeText || '找个你方便的时间').slice(0, 40),
message: String(parsed.message).slice(0, 200),
};
}
} catch { /* 落到兜底 */}
}
return { place: '咖啡馆', timeText: '找个你方便的时间', message: raw.slice(0, 200)};
}

/** 结束见面：生成回忆总结（记忆互通 · 写，调用方负责写入角色 memories）。 */
export async function summarizeStoryMeet(args: {
apiConfig: APIConfig;
char: CharacterProfile;
user: UserProfile;
session: StoryMeetSession;
}): Promise<string> {
const { apiConfig, char, user, session} = args;
const transcript = session.turns
.map(t => `${t.role === 'user'? (user.name || '用户'): char.name}：${t.content}`)
.join('\n')
.slice(-12000);
const messages: ApiMessage[] = [
{ role: 'system', content: '你负责把一次线下见面整理成长期记忆。只输出总结本身，不要客套话。'},
{
role: 'user',
content: `地点：${session.place}，时间：${session.timeText}。\n请用 150-300 字总结这次见面：发生了什么、聊了什么重要的话、关系或情绪有什么变化、约定了什么。以后线上聊天时要能凭这段总结想起这次见面。\n\n剧情记录：\n${transcript}`,
},
];
return callStoryMeetLlm(apiConfig, char, messages, '剧情见面总结');
}

/** 把见面回合写入同一消息库，线上侧记忆管线可感知（metadata.source='story_meet'）。 */
export async function persistStoryMeetTurn(charId: string, sessionId: string, turn: StoryMeetTurn): Promise<void> {
if (turn.role === 'narrator') return;
try {
await DB.saveMessage({
charId,
role: turn.role,
type: 'text',
content: turn.content,
metadata: { source: 'story_meet', storyMeetSessionId: sessionId, storyMeetTurnId: turn.id},
});
} catch {
// 写消息库失败不阻断剧情，存档仍在 localStorage
}
}

// ===== 兔子机 · 私聊邀请卡（邀请卡进私聊） =====
const CHAT_INVITE_KEY = 'tuzi:story-meet-chat-invite:v1';

export interface StoryMeetChatInviteState {
  /** 主动邀请卡开关，默认开 */
  enabled: boolean;
  /** 每角色最近一次主动邀请的本地日期（防刷：一天最多一张） */
  lastProactiveDateByChar: Record<string, string>;
  /** 私聊里接受后待开局的邀请，剧情见面 App 打开时消费 */
  pendingAccept?: StoryMeetInvite | null;
}

export function loadStoryMeetChatInviteState(): StoryMeetChatInviteState {
  try {
    const raw = localStorage.getItem(CHAT_INVITE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<StoryMeetChatInviteState>;
      return {
        enabled: p.enabled !== false,
        lastProactiveDateByChar: p.lastProactiveDateByChar && typeof p.lastProactiveDateByChar === 'object' ? p.lastProactiveDateByChar : {},
        pendingAccept: p.pendingAccept || null,
      };
    }
  } catch { /* 静默 */ }
  return { enabled: true, lastProactiveDateByChar: {}, pendingAccept: null };
}

export function saveStoryMeetChatInviteState(state: StoryMeetChatInviteState): void {
  try { localStorage.setItem(CHAT_INVITE_KEY, JSON.stringify(state)); } catch { /* 静默 */ }
}

export function isStoryMeetChatInviteEnabled(): boolean {
  return loadStoryMeetChatInviteState().enabled;
}

export function setStoryMeetChatInviteEnabled(enabled: boolean): void {
  const state = loadStoryMeetChatInviteState();
  state.enabled = enabled;
  saveStoryMeetChatInviteState(state);
}

function localDateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 亲密度读钱包（tuzi:wallet:v1 的 affection，默认 50），不 import 钱包模块避免耦合。 */
export function storyMeetAffectionOf(charId: string): number {
  try {
    const raw = localStorage.getItem('tuzi:wallet:v1');
    if (raw) {
      const p = JSON.parse(raw) as { affection?: Record<string, number> };
      const v = p.affection?.[charId];
      if (typeof v === 'number') return Math.max(0, Math.min(100, v));
    }
  } catch { /* 静默 */ }
  return 50;
}

/**
 * 主动邀请资格：开关开、今天还没主动发过，再按亲密度小概率命中。
 * 亲密度 50 约 8%，100 约 18%，0 约 3%。命中与否都由调用方在真正发出后 mark。
 */
export function shouldProactiveStoryMeetInvite(charId: string): boolean {
  const state = loadStoryMeetChatInviteState();
  if (!state.enabled) return false;
  if (state.lastProactiveDateByChar[charId] === localDateKey()) return false;
  const affection = storyMeetAffectionOf(charId);
  const probability = 0.03 + (affection / 100) * 0.15;
  return Math.random() < probability;
}

export function markProactiveStoryMeetInvite(charId: string): void {
  const state = loadStoryMeetChatInviteState();
  state.lastProactiveDateByChar[charId] = localDateKey();
  saveStoryMeetChatInviteState(state);
}

/** 私聊接受邀请：把邀请排队，剧情见面 App 打开时以它开局。 */
export function queuePendingStoryMeetAccept(invite: StoryMeetInvite): void {
  const state = loadStoryMeetChatInviteState();
  state.pendingAccept = invite;
  saveStoryMeetChatInviteState(state);
}

export function consumePendingStoryMeetAccept(): StoryMeetInvite | null {
  const state = loadStoryMeetChatInviteState();
  const pending = state.pendingAccept || null;
  if (pending) {
    state.pendingAccept = null;
    saveStoryMeetChatInviteState(state);
  }
  return pending;
}

/** 婉拒后角色回一句（走角色独立 API，失败由调用方静默）。 */
export async function generateStoryMeetDeclineReply(args: {
  apiConfig: APIConfig;
  char: CharacterProfile;
  user: UserProfile;
  invite: Pick<StoryMeetInvite, 'place' | 'timeText' | 'message'>;
}): Promise<string> {
  const { apiConfig, char, user, invite } = args;
  const messages = await ContextBuilder.buildCharacterRequest(
    {
      char,
      user,
      scene: 'chat.private',
      instructions: `你刚在私聊里邀请用户线下见面（地点：${invite.place}，时间：${invite.timeText}，你说：「${invite.message}」），用户婉拒了。`,
    },
    [{ role: 'user', content: '（我婉拒了这次见面邀请）请按你的性格回一句话，口语自然，不要纠缠，不要长篇大论。只输出这句话本身。' }],
  );
  const reply = await callStoryMeetLlm(apiConfig, char, messages as ApiMessage[], '剧情见面婉拒回复');
  return reply.slice(0, 200);
}
