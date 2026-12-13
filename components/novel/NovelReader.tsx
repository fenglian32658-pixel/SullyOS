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

interface NovelReaderProps {
  book: NovelBook;
  characters: CharacterProfile[];
  userProfile: UserProfile;
  apiConfig: APIConfig;
  addToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  onBack: () => void;
  onWrite: (direction: string) => void;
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
    if (!chapter || busy) return;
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
  const card = night ? 'bg-white/5 border-white/10' : 'bg-white border-slate-200/70';

  return (
    <div className={`h-full w-full flex flex-col font-sans ${bg}`}>
      <div className={`shrink-0 border-b ${night ? 'border-white/10' : 'border-slate-200/70'}`} style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="flex items-center gap-2 px-4 py-3">
          <button onClick={onBack} className="p-2 -ml-2 rounded-full active:scale-90 transition-transform">‹</button>
          <img src={book.coverImage || fallbackCoverDataUrl(book)} alt="" className="w-9 h-12 rounded-md object-cover shadow shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-bold truncate">{book.title}</div>
            <div className="text-[11px] opacity-60">{chapter ? chapter.title : '暂无章节'} · 共 {chapters.length} 章</div>
          </div>
          <button onClick={() => setFontSize(s => Math.max(14, s - 1))} className="px-2 py-1 text-sm font-bold">A-</button>
          <button onClick={() => setFontSize(s => Math.min(24, s + 1))} className="px-2 py-1 text-base font-bold">A+</button>
          <button onClick={() => setNight(n => !n)} className="px-2 py-1 text-sm">{night ? '日间' : '夜间'}</button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-6 pb-10">
        {!chapter ? (
          <div className="text-center opacity-60 py-20 text-sm">还没有章节，去写作页写第一章吧</div>
        ) : (
          <>
            <h2 className="text-xl font-black mb-5 font-serif">{chapter.title}</h2>
            {chapter.text.split(/\n{2,}/).filter(Boolean).map((para, i) => (
              <p key={i} className="mb-4 font-serif" style={{ fontSize, lineHeight: 1.9, textIndent: '2em' }}>{para}</p>
            ))}
            <div className="flex gap-3 my-8">
              <button disabled={chapterIndex <= 0} onClick={() => setChapterIndex(i => i - 1)} className={`flex-1 py-3 rounded-2xl border font-bold text-sm disabled:opacity-40 ${card}`}>上一章</button>
              <button disabled={chapterIndex >= chapters.length - 1} onClick={() => setChapterIndex(i => i + 1)} className={`flex-1 py-3 rounded-2xl border font-bold text-sm disabled:opacity-40 ${card}`}>下一章</button>
            </div>

            <div className={`rounded-3xl border p-4 mb-6 ${card}`}>
              <div className="font-black mb-1">续写下一章</div>
              <p className="text-xs opacity-60 mb-3">给个方向，或者自己写一段开头，AI 接着续</p>
              <textarea value={direction} onChange={e => setDirection(e.target.value)} placeholder="比如：下一章让他们吵一架，甜一点 / 或者直接写一段开头…" className={`w-full h-20 rounded-xl p-3 text-sm resize-none outline-none ${night ? 'bg-white/10' : 'bg-slate-100'}`} />
              <button onClick={() => onWrite(direction.trim())} className="w-full mt-3 py-3 rounded-2xl bg-rose-500 text-white font-bold text-sm active:scale-95 transition-transform">去续写</button>
            </div>

            <div className="font-black text-lg mb-1">评论区</div>
            <div className="text-xs opacity-60 mb-4">{chapterComments.length} 条评论</div>
            <div className="flex gap-2 mb-5">
              <button onClick={askCharacters} disabled={!!busy} className="flex-1 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-bold disabled:opacity-50 active:scale-95 transition-transform">让角色来评论</button>
              <button onClick={askPassersby} disabled={!!busy} className={`flex-1 py-2.5 rounded-2xl border text-sm font-bold disabled:opacity-50 active:scale-95 transition-transform ${card}`}>路人读者评论</button>
              <button onClick={askTips} disabled={!!busy} className="flex-1 py-2.5 rounded-2xl bg-amber-400 text-white text-sm font-bold disabled:opacity-50 active:scale-95 transition-transform">求打赏 🪙</button>
            </div>
            {busy && <div className="text-sm opacity-70 mb-4">{busy}</div>}
            <div className="space-y-4">
              {chapterComments.map(c => {
                const char = characters.find(x => x.id === c.authorId);
                const parent = c.replyToId ? comments.find(x => x.id === c.replyToId) : undefined;
                return (
                  <div key={c.id} className={`rounded-3xl border p-4 ${card}`}>
                    <div className="flex items-center gap-2 mb-2">
                      {char ? <TokenImg value={char.avatar} className="w-8 h-8 rounded-full object-cover" /> : <div className="w-8 h-8 rounded-full bg-rose-100 text-rose-500 flex items-center justify-center text-xs font-black">{c.authorName[0]}</div>}
                      <span className="font-bold text-sm">{c.authorName}</span>
                      {c.authorKind === 'character' && <span className="text-[10px] bg-rose-100 text-rose-500 px-1.5 py-0.5 rounded-full font-bold">角色</span>}
                      {c.tip && <span className="text-[10px] bg-amber-100 text-amber-600 px-1.5 py-0.5 rounded-full font-bold">🪙 打赏 {c.tip.amount} · {c.tip.item}</span>}
                      <span className="ml-auto text-[11px] opacity-50">♥ {c.likes}</span>
                    </div>
                    {parent && <div className="text-xs opacity-60 mb-1">回复 {parent.authorName}：「{parent.content.slice(0, 40)}」</div>}
                    <p className="text-sm leading-relaxed">{c.content}</p>
                    <div className="flex gap-2 mt-3">
                      <input value={replyDraft[c.id] || ''} onChange={e => setReplyDraft(prev => ({ ...prev, [c.id]: e.target.value }))} placeholder={`回复 ${c.authorName}…`} className={`flex-1 rounded-xl px-3 py-2 text-sm outline-none ${night ? 'bg-white/10' : 'bg-slate-100'}`} />
                      <button onClick={() => reply(c)} disabled={!!busy} className="px-4 rounded-xl bg-rose-500 text-white text-sm font-bold disabled:opacity-50">回复</button>
                    </div>
                  </div>
                );
              })}
              {chapterComments.length === 0 && <div className="text-center opacity-50 text-sm py-8">还没人评论，点上面让角色来看看</div>}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default NovelReader;
