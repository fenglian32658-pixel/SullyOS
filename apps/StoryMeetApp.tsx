// 兔子机 · 剧情见面（照 float 剧情见面玩法重新实现：邀请卡片 / 酒馆式剧情 / 分支存档 / 记忆互通）
import React, { useEffect, useMemo, useRef, useState} from 'react';
import { useOS} from '../context/OSContext';
import {
STORY_MEET_SCENES,
consumePendingStoryMeetAccept,
generateStoryMeetInvite,
isStoryMeetChatInviteEnabled,
setStoryMeetChatInviteEnabled,
generateStoryMeetReply,
loadStoryMeetStore,
persistStoryMeetTurn,
saveStoryMeetStore,
storyMeetId,
summarizeStoryMeet,
type StoryMeetInvite,
type StoryMeetSession,
type StoryMeetTurn,
} from '../utils/storyMeet';

const StoryMeetApp: React.FC = () => {
const { closeApp, characters, activeCharacterId, setActiveCharacterId, apiConfig, userProfile, addToast, updateCharacter} = useOS();
const [store, setStore] = useState(loadStoryMeetStore);
const [charId, setCharId] = useState(activeCharacterId || characters[0]?.id || '');
const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
const [scene, setScene] = useState<string>(STORY_MEET_SCENES[0]);
const [customPlace, setCustomPlace] = useState('');
const [input, setInput] = useState('');
const [busy, setBusy] = useState('');
const [error, setError] = useState('');
const [chatInviteEnabled, setChatInviteEnabled] = useState(isStoryMeetChatInviteEnabled);
const scrollRef = useRef<HTMLDivElement>(null);

const char = useMemo(() => characters.find(c => c.id === charId) || characters[0], [characters, charId]);
const session = store.sessions.find(s => s.id === activeSessionId) || null;
const pendingInvites = store.invites.filter(i => i.status === 'pending');
const mySessions = store.sessions
.filter(s =>!char || s.charId === char.id)
.sort((a, b) => b.updatedAt - a.updatedAt);

useEffect(() => { saveStoryMeetStore(store);}, [store]);
useEffect(() => {
scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth'});
}, [session?.turns.length, busy]);

const patchSession = (id: string, patch: Partial<StoryMeetSession>) =>
setStore(prev => ({
...prev,
sessions: prev.sessions.map(s => (s.id === id? {...s,...patch, updatedAt: Date.now()}: s)),
}));

const appendTurn = (sess: StoryMeetSession, turn: StoryMeetTurn): StoryMeetSession => {
const next = {...sess, turns: [...sess.turns, turn], updatedAt: Date.now()};
setStore(prev => ({...prev, sessions: prev.sessions.map(s => (s.id === sess.id? next: s))}));
void persistStoryMeetTurn(sess.charId, sess.id, turn);
return next;
};

const startSession = async (place: string, timeText: string, inviteMessage?: string) => {
if (!char || busy) return;
const sess: StoryMeetSession = {
id: storyMeetId(),
charId: char.id,
title: `${char.name} · ${place}`,
place,
timeText,
inviteMessage,
turns: [],
createdAt: Date.now(),
updatedAt: Date.now(),
};
setStore(prev => ({...prev, sessions: [sess,...prev.sessions]}));
setActiveSessionId(sess.id);
setBusy('opening');
setError('');
try {
const opening = await generateStoryMeetReply({ apiConfig, char, user: userProfile, session: sess, mode: 'opening'});
appendTurn(sess, { id: storyMeetId(), role: 'assistant', content: opening, createdAt: Date.now()});
} catch (e) {
setError(e instanceof Error? e.message: '开场生成失败');
} finally {
setBusy('');
}
};

// 私聊里接受了邀请卡：打开本 App 时以该邀请直接开局（只消费一次）。
const pendingAcceptConsumedRef = useRef(false);
const pendingAcceptRef = useRef<StoryMeetInvite | null>(null);
useEffect(() => {
if (pendingAcceptConsumedRef.current) return;
const pending = consumePendingStoryMeetAccept();
if (!pending) return;
pendingAcceptConsumedRef.current = true;
const target = characters.find(c => c.id === pending.charId);
if (target && target.id !== char?.id) {
setCharId(target.id);
setActiveCharacterId(target.id);
}
// startSession 用当前 char；角色不一致时等 char 切换后由下方 effect 补开
if (target && char && target.id === char.id) {
void startSession(pending.place, pending.timeText, pending.message);
} else if (target) {
pendingAcceptRef.current = pending;
}
}, [char?.id]);

useEffect(() => {
const pending = pendingAcceptRef.current;
if (!pending || !char || pending.charId !== char.id) return;
pendingAcceptRef.current = null;
void startSession(pending.place, pending.timeText, pending.message);
}, [char?.id]);

const askInvite = async () => {
if (!char || busy) return;
setBusy('invite');
setError('');
try {
const invite = await generateStoryMeetInvite({ apiConfig, char, user: userProfile});
const card: StoryMeetInvite = {
...invite,
id: storyMeetId(),
charId: char.id,
createdAt: Date.now(),
status: 'pending',
};
setStore(prev => ({...prev, invites: [card,...prev.invites]}));
addToast(`${char.name} 发来了一张见面邀请卡`, 'success');
} catch (e) {
setError(e instanceof Error? e.message: '邀请生成失败');
} finally {
setBusy('');
}
};

const answerInvite = (invite: StoryMeetInvite, accept: boolean) => {
setStore(prev => ({
...prev,
invites: prev.invites.map(i => (i.id === invite.id? {...i, status: accept? 'accepted' as const: 'declined' as const}: i)),
}));
if (accept) void startSession(invite.place, invite.timeText, invite.message);
};

const send = async (mode: 'reply' | 'continue') => {
if (!char ||!session || busy) return;
const text = input.trim();
if (mode === 'reply' &&!text) return;
let sess = session;
if (mode === 'reply') {
sess = appendTurn(sess, { id: storyMeetId(), role: 'user', content: text, createdAt: Date.now()});
setInput('');
}
setBusy(mode);
setError('');
try {
const reply = await generateStoryMeetReply({
apiConfig, char, user: userProfile, session: sess, userInput: text, mode,
});
appendTurn(sess, { id: storyMeetId(), role: 'assistant', content: reply, createdAt: Date.now()});
} catch (e) {
setError(e instanceof Error? e.message: '生成失败');
} finally {
setBusy('');
}
};

const reroll = async () => {
if (!char ||!session || busy) return;
const lastAssistant = [...session.turns].reverse().find(t => t.role === 'assistant');
if (!lastAssistant) return;
const trimmed: StoryMeetSession = {
...session,
turns: session.turns.slice(0, session.turns.indexOf(lastAssistant)),
};
const lastUser = [...trimmed.turns].reverse().find(t => t.role === 'user');
setStore(prev => ({...prev, sessions: prev.sessions.map(s => (s.id === session.id? trimmed: s))}));
setBusy('reroll');
setError('');
try {
const reply = await generateStoryMeetReply({
apiConfig, char, user: userProfile, session: trimmed,
userInput: lastUser?.content || '',
mode: trimmed.turns.length? 'reply': 'opening',
});
appendTurn(trimmed, { id: storyMeetId(), role: 'assistant', content: reply, createdAt: Date.now()});
} catch (e) {
setError(e instanceof Error? e.message: '重新生成失败');
} finally {
setBusy('');
}
};

/** 分支：从某个节点复制出一条新存档线，原存档不动。 */
const branchFrom = (turnId: string) => {
if (!session) return;
const idx = session.turns.findIndex(t => t.id === turnId);
if (idx < 0) return;
const branch: StoryMeetSession = {
...session,
id: storyMeetId(),
title: `${session.title} · 分支`,
parentSessionId: session.id,
branchFromTurnId: turnId,
turns: session.turns.slice(0, idx + 1),
createdAt: Date.now(),
updatedAt: Date.now(),
endedAt: undefined,
summary: undefined,
};
setStore(prev => ({...prev, sessions: [branch,...prev.sessions]}));
setActiveSessionId(branch.id);
addToast('已从这个节点开出一条新分支', 'success');
};

/** 结束见面：总结写回角色记忆，线上聊天也能记得（记忆互通）。 */
const endSession = async () => {
if (!char ||!session || busy) return;
setBusy('ending');
setError('');
try {
const summary = await summarizeStoryMeet({ apiConfig, char, user: userProfile, session});
patchSession(session.id, { endedAt: Date.now(), summary});
const today = new Date();
const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
updateCharacter(char.id, prev => ({
memories: [
...(prev.memories || []),
{ id: storyMeetId(), date, summary: `${summary}`, mood: 'story_meet'},
],
}));
addToast('见面回忆已存进记忆，线上聊天也会记得', 'success');
} catch (e) {
setError(e instanceof Error? e.message: '总结失败，存档已保留，可稍后再结束');
} finally {
setBusy('');
}
};

const deleteSession = (id: string) => {
setStore(prev => ({...prev, sessions: prev.sessions.filter(s => s.id!== id)}));
if (activeSessionId === id) setActiveSessionId(null);
};

if (!char) {
return (
<div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
<p>还没有角色，先去「神经链接」创建一个吧。</p>
<button className="px-4 py-2 rounded-full bg-slate-800 text-white" onClick={closeApp}>返回桌面</button>
</div>
);
}

return (
<div className="h-full flex flex-col bg-[#faf7f2] text-slate-800">
<header className="flex items-center gap-3 px-4 pt-12 pb-3 border-b border-slate-200/70">
<button
className="text-sm text-slate-500"
onClick={() => (session? setActiveSessionId(null): closeApp())}
>
← {session? '存档': '桌面'}
</button>
<div className="flex-1 min-w-0">
<h1 className="font-bold truncate">{session? session.title: '剧情见面'}</h1>
<p className="text-xs text-slate-500 truncate">
{session? `${session.place} · ${session.timeText}`: '角色会邀请你见面，也可以由你主动邀请'}
</p>
</div>
{session &&!session.endedAt && (
<button className="text-sm px-3 py-1.5 rounded-full bg-rose-100 text-rose-600" disabled={!!busy} onClick={() => void endSession()}>
{busy === 'ending'? '整理回忆…': '结束见面'}
</button>
)}
</header>

{error && <p className="mx-4 mt-3 text-sm text-rose-600 bg-rose-50 rounded-xl px-3 py-2">{error}</p>}

{!session && (
<div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
<section>
<h2 className="text-sm font-bold mb-2">和谁见面</h2>
<div className="flex gap-2 flex-wrap">
{characters.map(c => (
<button
key={c.id}
onClick={() => { setCharId(c.id); setActiveCharacterId(c.id);}}
className={`px-3 py-1.5 rounded-full text-sm ${c.id === char.id? 'bg-slate-800 text-white': 'bg-white border border-slate-200'}`}
>
{c.name}
</button>
))}
</div>
</section>

{pendingInvites.filter(i => i.charId === char.id).map(invite => (
<section key={invite.id} className="rounded-3xl bg-gradient-to-br from-rose-100 to-amber-50 border border-rose-200 p-4 shadow-sm">
<p className="text-xs text-rose-500 font-bold">💌 {char.name} 的见面邀请</p>
<p className="mt-2 text-[15px] leading-relaxed">「{invite.message}」</p>
<p className="mt-2 text-sm text-slate-600">📍 {invite.place}　🕐 {invite.timeText}</p>
<div className="mt-3 flex gap-2">
<button className="flex-1 py-2 rounded-full bg-rose-500 text-white font-bold" disabled={!!busy} onClick={() => answerInvite(invite, true)}>
接受，去见面
</button>
<button className="px-4 py-2 rounded-full bg-white/80 text-slate-500" disabled={!!busy} onClick={() => answerInvite(invite, false)}>
先不了
</button>
</div>
</section>
))}

<section className="rounded-3xl bg-white border border-slate-200 p-4">
<h2 className="text-sm font-bold">等 {char.name} 邀请你</h2>
<p className="text-xs text-slate-500 mt-1">角色会按自己的性格和你们聊过的内容，定地点和时间发来邀请卡。私聊里也能收到邀请卡，点接受直接来这里见面。</p>
<label className="mt-3 flex items-center justify-between gap-3 text-sm">
<span>私聊主动邀请卡<span className="block text-xs text-slate-400">角色偶尔在私聊里主动约你，每天最多一张</span></span>
<input
type="checkbox"
checked={chatInviteEnabled}
onChange={e => { setChatInviteEnabled(e.target.checked); setStoryMeetChatInviteEnabled(e.target.checked); }}
className="w-5 h-5 accent-rose-500"
/>
</label>
<button className="mt-3 w-full py-2.5 rounded-full bg-slate-800 text-white font-bold" disabled={!!busy} onClick={() => void askInvite()}>
{busy === 'invite'? '正在想怎么约你…': '看看 ta 会不会约我'}
</button>
</section>

<section className="rounded-3xl bg-white border border-slate-200 p-4">
<h2 className="text-sm font-bold">你主动邀请</h2>
<div className="flex gap-2 flex-wrap mt-3">
{STORY_MEET_SCENES.map(s => (
<button
key={s}
onClick={() => { setScene(s); setCustomPlace('');}}
className={`px-3 py-1.5 rounded-full text-sm ${scene === s &&!customPlace? 'bg-rose-500 text-white': 'bg-slate-100'}`}
>
{s}
</button>
))}
</div>
<input
className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
placeholder="或自己写地点，如：学校天台"
value={customPlace}
onChange={e => setCustomPlace(e.target.value)}
/>
<button
className="mt-3 w-full py-2.5 rounded-full bg-rose-500 text-white font-bold"
disabled={!!busy}
onClick={() => void startSession(customPlace.trim() || scene, '现在')}
>
{busy === 'opening'? '正在赴约…': `约 ${char.name} 去${customPlace.trim() || scene}`}
</button>
</section>

<section>
<h2 className="text-sm font-bold mb-2">剧情存档</h2>
{mySessions.length === 0 && <p className="text-sm text-slate-400">还没有存档，赴一次约就会出现在这里。</p>}
<div className="space-y-2">
{mySessions.map(s => (
<div key={s.id} className="flex items-center gap-2 rounded-2xl bg-white border border-slate-200 px-3 py-2.5">
<button className="flex-1 text-left min-w-0" onClick={() => setActiveSessionId(s.id)}>
<span className="block truncate text-sm font-medium">{s.title}{s.parentSessionId? '（分支）': ''}</span>
<span className="block text-xs text-slate-400">
{s.turns.length} 段剧情 · {new Date(s.updatedAt).toLocaleString()}{s.endedAt? ' · 已结束': ''}
</span>
</button>
<button className="text-xs text-slate-400" onClick={() => deleteSession(s.id)}>删除</button>
</div>
))}
</div>
</section>
</div>
)}

{session && (
<>
<div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4">
{session.turns.map(turn => (
<div key={turn.id} className="mb-5 group">
<p className={`text-xs font-bold mb-1 ${turn.role === 'user'? 'text-sky-600': 'text-rose-500'}`}>
{turn.role === 'user'? (userProfile.name || '你'): char.name}
</p>
<p className="whitespace-pre-wrap leading-[1.9] text-[15px]">{turn.content}</p>
<button
className="mt-1 text-xs text-slate-400 opacity-70"
disabled={!!busy}
onClick={() => branchFrom(turn.id)}
>
从这里开分支
</button>
</div>
))}
{busy && busy!== 'ending' && <p className="text-sm text-slate-400 animate-pulse">{char.name} 正在写这一段…</p>}
{session.summary && (
<div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm leading-relaxed">
<p className="font-bold text-amber-700 mb-1">这次见面的回忆（已存进记忆）</p>
{session.summary}
</div>
)}
</div>

{!session.endedAt && (
<div className="border-t border-slate-200 bg-white/90 px-4 py-3 pb-8">
<textarea
className="w-full rounded-2xl border border-slate-200 px-3 py-2.5 text-[15px] resize-none"
rows={3}
placeholder="写你的话，或 *动作描写*，如：*走过去，在他对面坐下* 好久不见。"
value={input}
onChange={e => setInput(e.target.value)}
/>
<div className="flex gap-2 mt-2">
<button className="flex-1 py-2.5 rounded-full bg-rose-500 text-white font-bold" disabled={!!busy ||!input.trim()} onClick={() => void send('reply')}>
发送
</button>
<button className="px-4 py-2.5 rounded-full bg-slate-100 text-sm" disabled={!!busy} onClick={() => void send('continue')}>
继续写
</button>
<button className="px-4 py-2.5 rounded-full bg-slate-100 text-sm" disabled={!!busy} onClick={() => void reroll()}>
重写上一段
</button>
</div>
</div>
)}
</>
)}
</div>
);
};

export default StoryMeetApp;
