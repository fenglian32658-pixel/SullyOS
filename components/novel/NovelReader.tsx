// 兔子机 · 小说阅读器（番茄/晋江式）+ 章节评论区
import React, { useEffect, useMemo, useState } from 'react';
import type { APIConfig, CharacterProfile, NovelBook, UserProfile } from '../../types';
import TokenImg from '../os/TokenImg';
import {
  NovelComment, deriveNovelChapters, loadNovelComments, saveNovelComments,
  loadNovelProgress, saveNovelProgress, novelId,
  generateCharacterComment, generatePasserbyComments, generateCommentReply,
} from '../../utils/novelComments';
import {
  loadWallet, applyTx, affectionOf, addAffection, saveWallet,
  generateCharacterTip, generatePasserbyTip, CURRENCY_NAME,
} from '../../utils/tuziWallet';
import { fallbackCoverDataUrl } from '../../utils/novelCover';
import { queueChatLinkEvent } from '../../utils/chatLinkEvents';
import { isNovelTipEnabled } from '../../utils/novelTipToggle';

interface NovelReaderProps {
  book: NovelBook;
  characters: CharacterProfile[];
  userProfile: UserProfile;
  apiConfig: APIConfig;
  addToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  onBack: () => void;
  onWrite: (direction: string) => void;
}

function fmtCommentTime(ts: number): string {
  const d = new Date(ts);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

const NovelReader: React.FC<NovelReaderProps> = ({ book, characters, userProfile, apiConfig, addToast, onBack, onWrite }) => {
  const chapters = useMemo(() => deriveNovelChapters(book.segments), [book.segments]);
  const [chapterIndex, setChapterIndex] = useState(() => Math.min(loadNovelProgress(book.id), Math.max(chapters.length - 1, 0)));
  const [fontSize, setFontSize] = useState(17);
  const [night, setNight] = useState(false);
  const [comments, setComments] = useState<NovelComment[]>(() => loadNovelComments(book.id));
  const [busy, setBusy] = useState('');
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [direction, setDirection] = useState('');

  const chapter = chapters[chapterIndex];
  const chapterComments = comments.filter(c => c.chapterIndex === chapterIndex);
  const commenters = characters.filter(c => book.collaboratorIds.includes(c.id) || book.protagonists.some(p => p.name === c.name));
  const pool = commenters.length ? commenters : characters;

  useEffect(() => { saveNovelProgress(book.id, chapterIndex); }, [book.id, chapterIndex]);
  useEffect(() => { saveNovelComments(book.id, comments); }, [book.id, comments]);

  const pushComments = (list: NovelComment[]) => setComments(prev => [...prev, ...list]);

  const askCharacters = async () => {
    if (!chapter || busy) return;
    setBusy('角色正在看这一章…');
    try {
      const picks = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(3, pool.length));
      for (const char of picks) {
        const content = await generateCharacterComment({ apiConfig, char, user: userProfile, book, chapter, chapterIndex });
        pushComments([{ id: novelId('cmt'), bookId: book.id, chapterIndex, authorKind: 'character', authorId: char.id, authorName: char.name, content, createdAt: Date.now(), likes: Math.floor(Math.random() * 50) }]);
      }
    } catch (e) { addToast(e instanceof Error ? e.message : '评论生成失败', 'error'); }
    finally { setBusy(''); }
  };

  const askPassersby = async () => {
    if (!chapter || busy) return;
    setBusy('路人读者涌入评论区…');
    try {
      const list = await generatePasserbyComments({ apiConfig, book, chapter });
      pushComments(list.map(p => ({ id: novelId('cmt'), bookId: book.id, chapterIndex, authorKind: 'passerby' as const, authorId: p.authorName, authorName: p.authorName, content: p.content, createdAt: Date.now(), likes: Math.floor(Math.random() * 200) })));
    } catch (e) { addToast(e instanceof Error ? e.message : '评论生成失败', 'error'); }
    finally { setBusy(''); }
  };

  /** 求打赏：1-2 个角色 + 偶尔路人打赏兔子币，收入进账户，评论区留打赏记录。冷却防刷。 */
  const askTips = async () => {
    if (!chapter || busy || !isNovelTipEnabled()) return;
    const wallet = loadWallet();
    const last = wallet.tipCooldown[book.id] || 0;
    if (Date.now() - last < 5 * 60 * 1000) { addToast('刚求过打赏，让读者缓一缓（5 分钟冷却）', 'info'); return; }
    wallet.tipCooldown[book.id] = Date.now();
    saveWallet(wallet);
    setBusy('读者们正在掏兔子币…');
    try {
      const picks = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(2, pool.length));
      let total = 0;
      for (const char of picks) {
        const tip = await generateCharacterTip({ apiConfig, char, user: userProfile, book, chapter, affection: affectionOf(loadWallet(), char.id) });
        const w = loadWallet();
        applyTx(w, { kind: 'income', amount: tip.amount, label: '小说打赏', detail: `${char.name} 打赏《${book.title}》· ${tip.item}`, charId: char.id, charName: char.name, bookId: book.id });
        addAffection(w, char.id, 1);
        saveWallet(w);
        total += tip.amount;
        const tipCommentId = novelId('cmt');
        pushComments([{ id: tipCommentId, bookId: book.id, chapterIndex, authorKind: 'character', authorId: char.id, authorName: char.name, content: tip.message, createdAt: Date.now(), likes: Math.floor(Math.random() * 80), tip: { amount: tip.amount, item: tip.item } }]);
        // 活人感联动：打赏后下次私聊偶尔提一句
        queueChatLinkEvent({ id: `link-${tipCommentId}`, charId: char.id, kind: 'tip', detail: `看了《${book.title}》${chapter.title}，打赏了 ${tip.amount} 兔子币（${tip.item}），留言：「${tip.message.slice(0, 60)}」`, chance: 0.5 });
      }
      if (Math.random() < 0.6) {
        const tip = generatePasserbyTip();
        const w = loadWallet();
        applyTx(w, { kind: 'income', amount: tip.amount, label: '小说打赏', detail: `${tip.authorName} 打赏《${book.title}》· ${tip.item}`, bookId: book.id });
        total += tip.amount;
        pushComments([{ id: novelId('cmt'), bookId: book.id, chapterIndex, authorKind: 'passerby', authorId: tip.authorName, authorName: tip.authorName, content: tip.message, createdAt: Date.now(), likes: Math.floor(Math.random() * 120), tip: { amount: tip.amount, item: tip.item } }]);
      }
      if (total > 0) addToast(`收到打赏 ${total} ${CURRENCY_NAME}，已进账户，去商店花吧`, 'success');
    } catch (e) { addToast(e instanceof Error ? e.message : '打赏失败', 'error'); }
    finally { setBusy(''); }
  };

  const reply = async (target: NovelComment) => {
    const text = (replyDraft[target.id] || '').trim();
    if (!text || busy) return;
    setReplyDraft(prev => ({ ...prev, [target.id]: '' }));
    pushComments([{ id: novelId('cmt'), bookId: book.id, chapterIndex, authorKind: 'user', authorId: 'user', authorName: userProfile.name || '我', content: text, replyToId: target.id, createdAt: Date.now(), likes: 0 }]);
    const char = characters.find(c => c.id === target.authorId);
    if (target.authorKind === 'character' && char && chapter) {
      setBusy(`${char.name} 正在回复…`);
      try {
        const content = await generateCommentReply({ apiConfig, char, user: userProfile, book, chapter, original: target.content, userReply: text });
        pushComments([{ id: novelId('cmt'), bookId: book.id, chapterIndex, authorKind: 'character', authorId: char.id, authorName: char.name, content, replyToId: target.id, createdAt: Date.now(), likes: 0 }]);
      } catch (e) { addToast(e instanceof Error ? e.message : '回复失败', 'error'); }
      finally { setBusy(''); }
    }
  };

  const bg = night ? 'bg-[#14161c] text-slate-300' : 'bg-[#f7f3ea] text-slate-800';
  const card = night
    ? 'bg-white/5 border-white/10 shadow-[0_10px_30px_-14px_rgba(0,0,0,0.6)]'
    : 'bg-white border-slate-100 shadow-[0_10px_30px_-12px_rgba(80,70,120,0.18)]';
  const inputBg = night ? 'bg-white/10 placeholder:text-slate-500' : 'bg-slate-100/80 placeholder:text-slate-400';
  const muted = night ? 'text-slate-500' : 'text-slate-400';

  return (
    <div className={`h-full w-full flex flex-col font-sans animate-fade-in ${bg}`}>
      <div className={`shrink-0 border-b backdrop-blur-md z-10 ${night ? 'border-white/10 bg-[#14161c]/80' : 'border-slate-200/60 bg-[#f7f3ea]/85'}`} style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="mx-auto w-full max-w-[42rem] flex items-center gap-2 px-4 py-2.5">
          <button onClick={onBack} aria-label="返回书架" className={`p-2 -ml-2 rounded-full active:scale-90 transition-transform ${night ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}>
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
          </button>
          <img src={book.coverImage || fallbackCoverDataUrl(book)} alt="" className="w-8 aspect-[3/4] rounded-[0.4rem] object-cover shadow-[0_4px_12px_-4px_rgba(80,70,120,0.45)] shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-bold leading-tight truncate">{book.title}</div>
            <div className={`text-[11px] leading-tight mt-0.5 truncate ${muted}`}>{chapter ? chapter.title : '暂无章节'} · 共 {chapters.length} 章</div>
          </div>
          <div className={`flex items-center shrink-0 rounded-full border p-0.5 ${night ? 'border-white/10 bg-white/5' : 'border-slate-200/80 bg-white/70'}`}>
            <button onClick={() => setFontSize(s => Math.max(14, s - 1))} aria-label="减小字号" className="px-2 py-1 text-[13px] font-bold rounded-full active:scale-90 transition-transform">A-</button>
            <button onClick={() => setFontSize(s => Math.min(24, s + 1))} aria-label="增大字号" className="px-2 py-1 text-[15px] font-bold rounded-full active:scale-90 transition-transform">A+</button>
            <button onClick={() => setNight(n => !n)} className={`px-2.5 py-1 text-xs font-bold rounded-full active:scale-95 transition-transform ${night ? 'bg-white/10' : 'bg-slate-100'}`}>{night ? '日间' : '夜间'}</button>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar"><div className="mx-auto w-full max-w-[42rem] px-5 sm:px-8 pt-7 pb-12">
        {!chapter ? (
          <div className={`text-center py-16 px-6 rounded-[1.75rem] border border-dashed ${night ? 'border-white/15 text-slate-500' : 'border-slate-300/70 text-slate-400'}`}>
            <div className="text-sm font-bold mb-1">还没有章节</div>
            <div className="text-xs">去写作页写第一章吧</div>
          </div>
        ) : (
          <>
            <div className="mb-7">
              <div className={`text-[11px] font-bold tracking-[0.2em] mb-2 ${muted}`}>第 {chapterIndex + 1} / {chapters.length} 章 · {chapter.text.length} 字</div>
              <h2 className="text-[22px] font-black leading-snug font-serif">{chapter.title}</h2>
              <div className="flex items-center gap-2 mt-4" aria-hidden="true">
                <span className={`h-px flex-1 ${night ? 'bg-white/10' : 'bg-slate-300/50'}`} />
                <span className={`w-1.5 h-1.5 rounded-full ${night ? 'bg-white/25' : 'bg-slate-300'}`} />
                <span className={`h-px flex-1 ${night ? 'bg-white/10' : 'bg-slate-300/50'}`} />
              </div>
            </div>
            {chapter.text.split(/\n{2,}/).filter(Boolean).map((para, i) => (
              <p key={i} className="font-serif text-justify" style={{ fontSize, lineHeight: 1.95, letterSpacing: '0.02em', textIndent: '2em', marginBottom: '1.1em' }}>{para}</p>
            ))}
            <div className="flex items-center gap-3 my-9">
              <button disabled={chapterIndex <= 0} onClick={() => setChapterIndex(i => i - 1)} className={`flex-1 py-3.5 rounded-[1.25rem] border font-bold text-sm disabled:opacity-35 active:scale-[0.98] transition-transform ${card}`}>‹ 上一章</button>
              <span className={`text-[11px] font-bold tabular-nums shrink-0 ${muted}`}>{chapterIndex + 1} / {chapters.length}</span>
              <button disabled={chapterIndex >= chapters.length - 1} onClick={() => setChapterIndex(i => i + 1)} className={`flex-1 py-3.5 rounded-[1.25rem] border font-bold text-sm disabled:opacity-35 active:scale-[0.98] transition-transform ${card}`}>下一章 ›</button>
            </div>

            <div className={`rounded-[1.75rem] border p-5 mb-8 ${card}`}>
              <div className="text-[15px] font-black tracking-wide mb-1">续写下一章</div>
              <p className={`text-xs leading-relaxed mb-3 ${muted}`}>给个方向，或者自己写一段开头，AI 接着续</p>
              <textarea value={direction} onChange={e => setDirection(e.target.value)} placeholder="比如：下一章让他们吵一架，甜一点 / 或者直接写一段开头…" className={`w-full h-20 rounded-2xl p-3.5 text-sm leading-relaxed resize-none outline-none focus:ring-2 focus:ring-rose-300/60 transition-shadow ${inputBg}`} />
              <button onClick={() => onWrite(direction.trim())} className="w-full mt-3 py-3.5 rounded-[1.25rem] bg-rose-500 text-white font-bold text-sm shadow-[0_8px_20px_-8px_rgba(244,63,94,0.7)] active:scale-[0.98] transition-transform">去续写</button>
            </div>

            <div className="flex items-baseline gap-2 mb-4">
              <span className="text-lg font-black tracking-wide">评论区</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums ${night ? 'bg-white/10 text-slate-400' : 'bg-slate-900/5 text-slate-500'}`}>{chapterComments.length} 条</span>
            </div>
            <div className="flex gap-2 mb-5">
              <button onClick={askCharacters} disabled={!!busy} className="flex-1 py-3 rounded-[1.25rem] bg-slate-900 text-white text-[13px] font-bold shadow-[0_8px_20px_-10px_rgba(15,23,42,0.8)] disabled:opacity-40 active:scale-[0.97] transition-transform">让角色来评论</button>
              <button onClick={askPassersby} disabled={!!busy} className={`flex-1 py-3 rounded-[1.25rem] border text-[13px] font-bold disabled:opacity-40 active:scale-[0.97] transition-transform ${card}`}>路人读者评论</button>
              {isNovelTipEnabled() && <button onClick={askTips} disabled={!!busy} className="flex-1 py-3 rounded-[1.25rem] bg-amber-400 text-white text-[13px] font-bold shadow-[0_8px_20px_-8px_rgba(245,158,11,0.8)] disabled:opacity-40 active:scale-[0.97] transition-transform">求打赏 🪙</button>}
            </div>
            {busy && (
              <div className={`flex items-center gap-2.5 text-[13px] font-bold mb-4 px-4 py-3 rounded-[1.25rem] border ${card}`} role="status">
                <span className={`w-4 h-4 shrink-0 rounded-full border-2 animate-spin ${night ? 'border-white/20 border-t-rose-400' : 'border-slate-200 border-t-rose-500'}`} />
                {busy}
              </div>
            )}
            <div className="space-y-3">
              {chapterComments.map((c, floor) => {
                const char = characters.find(x => x.id === c.authorId);
                const parent = c.replyToId ? comments.find(x => x.id === c.replyToId) : undefined;
                return (
                  <div key={c.id} className={`rounded-[1.5rem] border p-4 animate-fade-in ${card}`}>
                    <div className="flex items-center gap-2.5 mb-2.5">
                      {char ? <TokenImg value={char.avatar} className={`w-9 h-9 rounded-full object-cover shrink-0 ring-2 ${night ? 'ring-white/10' : 'ring-slate-50'}`} /> : <div className="w-9 h-9 rounded-full bg-rose-100 text-rose-500 flex items-center justify-center text-[13px] font-black shrink-0">{c.authorName[0]}</div>}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm truncate">{c.authorName}</span>
                          {c.authorKind === 'character' && <span className="text-[10px] bg-rose-100 text-rose-500 px-1.5 py-0.5 rounded-full font-bold shrink-0">角色</span>}
                          {c.tip && isNovelTipEnabled() && <span className="text-[10px] bg-amber-100 text-amber-600 px-1.5 py-0.5 rounded-full font-bold shrink-0">🪙 打赏 {c.tip.amount} · {c.tip.item}</span>}
                        </div>
                        <div className={`text-[11px] mt-0.5 tabular-nums ${muted}`}>#{floor + 1} 楼 · {fmtCommentTime(c.createdAt)}</div>
                      </div>
                      <span className={`text-[11px] font-bold tabular-nums shrink-0 ${muted}`}>♥ {c.likes}</span>
                    </div>
                    {parent && <div className={`text-xs leading-relaxed mb-2.5 rounded-xl px-3 py-2 border-l-2 ${night ? 'bg-white/5 border-rose-400/50 text-slate-400' : 'bg-slate-50 border-rose-200 text-slate-500'}`}>回复 <span className="font-bold">{parent.authorName}</span>：「{parent.content.slice(0, 40)}」</div>}
                    <p className="text-sm leading-[1.75]">{c.content}</p>
                    <div className="flex gap-2 mt-3.5">
                      <input value={replyDraft[c.id] || ''} onChange={e => setReplyDraft(prev => ({ ...prev, [c.id]: e.target.value }))} placeholder={`回复 ${c.authorName}…`} className={`flex-1 min-w-0 rounded-full px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-rose-300/60 transition-shadow ${inputBg}`} />
                      <button onClick={() => reply(c)} disabled={!!busy || !(replyDraft[c.id] || '').trim()} className="px-5 rounded-full bg-rose-500 text-white text-sm font-bold shrink-0 disabled:opacity-40 active:scale-95 transition-transform">回复</button>
                    </div>
                  </div>
                );
              })}
              {chapterComments.length === 0 && (
                <div className={`text-center py-12 px-6 rounded-[1.5rem] border border-dashed ${night ? 'border-white/15 text-slate-500' : 'border-slate-300/70 text-slate-400'}`}>
                  <div className="text-sm font-bold mb-1">还没人评论</div>
                  <div className="text-xs">点上面让角色来看看这一章</div>
                </div>
              )}
            </div>
          </>
        )}
        </div>
      </div>
    </div>
  );
};

export default NovelReader;
