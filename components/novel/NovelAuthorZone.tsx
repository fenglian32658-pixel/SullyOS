// 兔子机 · 小说作者专区：数据总览 / 作品 / 最近评论 / 角色打卡墙 / 留言墙
import React, { useEffect, useMemo, useState } from 'react';
import type { APIConfig, CharacterProfile, NovelBook, UserProfile } from '../../types';
import TokenImg from '../os/TokenImg';
import { deriveNovelChapters } from '../../utils/novelComments';
import {
  loadAuthorStore, loadAllNovelComments, localDateKey,
  runAuthorCatchUp, setOfflineEnabled, type NovelAuthorStore,
} from '../../utils/novelAuthor';
import { loadWallet, walletTotals, CURRENCY_NAME } from '../../utils/tuziWallet';
import { fallbackCoverDataUrl } from '../../utils/novelCover';
import { isNovelTipEnabled } from '../../utils/novelTipToggle';

// 与原版 App 对齐的卡片语言：白底、大圆角、柔阴影、slate 边框
const CARD = 'bg-white rounded-[1.5rem] border border-slate-100 shadow-[0_10px_30px_-12px_rgba(80,70,120,0.18)]';
const EMPTY = 'text-center py-10 px-6 rounded-[1.5rem] border border-dashed border-slate-200 text-slate-400';
const SECTION_TITLE = 'text-[15px] font-black text-slate-800 tracking-wide';
const COUNT_PILL = 'text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full tabular-nums';

interface NovelAuthorZoneProps {
  novels: NovelBook[];
  characters: CharacterProfile[];
  userProfile: UserProfile;
  apiConfig: APIConfig;
  addToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  onBack: () => void;
  onOpenBook: (book: NovelBook) => void;
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const today = localDateKey(Date.now());
  const day = localDateKey(ts);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (day === today) return `今天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

const NovelAuthorZone: React.FC<NovelAuthorZoneProps> = ({ novels, characters, userProfile, apiConfig, addToast, onBack, onOpenBook }) => {
  const [store, setStore] = useState<NovelAuthorStore>(() => loadAuthorStore());
  const [busy, setBusy] = useState(false);

  const refresh = () => setStore(loadAuthorStore());

  const catchUp = async (manual: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await runAuthorCatchUp({ apiConfig, characters, user: userProfile, novels });
      refresh();
      if (manual) {
        if (r.checkinsAdded || r.offlineAdded) addToast(`角色们来了：打卡 ${r.checkinsAdded} 条，留言/评论 ${r.offlineAdded} 条`, 'success');
        else addToast('今天已经打过卡了，或者还没配置 API', 'info');
      }
    } finally { setBusy(false); }
  };

  // 打开作者专区自动补齐当天打卡与离线评论
  useEffect(() => { void catchUp(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    const words = novels.reduce((acc, b) => acc + b.segments.reduce((a, s) => a + (s.type === 'story' ? s.content.length : 0), 0), 0);
    const chapters = novels.reduce((acc, b) => acc + deriveNovelChapters(b.segments).length, 0);
    const comments = loadAllNovelComments();
    const checkinDays = new Set(store.checkins.map(c => c.date)).size;
    const todayCount = store.checkins.filter(c => c.date === localDateKey(Date.now())).length;
    const wallet = loadWallet();
    const totals = walletTotals(wallet);
    const recentTips = wallet.txs.filter(tx => tx.kind === 'income' && tx.label.includes('打赏')).slice(0, 5);
    return { works: novels.length, words, chapters, commentCount: comments.length, checkinDays, todayCount, comments, balance: wallet.balance, tipIncome: totals.tipIncome, recentTips };
  }, [novels, store]);

  const recentComments = useMemo(
    () => [...stats.comments].sort((a, b) => b.createdAt - a.createdAt).slice(0, 10),
    [stats.comments],
  );
  const checkins = useMemo(() => [...store.checkins].sort((a, b) => b.createdAt - a.createdAt).slice(0, 20), [store.checkins]);
  const guestbook = useMemo(() => [...store.guestbook].sort((a, b) => b.createdAt - a.createdAt).slice(0, 20), [store.guestbook]);
  const avatarOf = (charId: string) => characters.find(c => c.id === charId)?.avatar;
  const bookTitle = (bookId: string) => novels.find(b => b.id === bookId)?.title || '已删除的作品';

  const statCards: { label: string; value: string }[] = [
    { label: '作品', value: String(stats.works) },
    { label: '总字数', value: stats.words >= 10000 ? `${(stats.words / 10000).toFixed(1)}万` : String(stats.words) },
    { label: '章节', value: String(stats.chapters) },
    { label: '评论', value: String(stats.commentCount) },
    { label: '打卡天数', value: String(stats.checkinDays) },
    ...(isNovelTipEnabled() ? [{ label: '打赏收入', value: `🪙${stats.tipIncome}` }] : [{ label: '今日打卡', value: String(stats.todayCount) }]),
  ];

  return (
    <div className="h-full w-full bg-slate-50 flex flex-col font-sans relative animate-fade-in">
      <div className="bg-white/80 backdrop-blur-md z-20 shrink-0 border-b border-slate-100" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="mx-auto w-full max-w-2xl flex items-center justify-between px-4 sm:px-5 py-3">
          <button onClick={onBack} aria-label="返回书架" className="p-2.5 -ml-2.5 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
          </button>
          <span className="font-black text-[22px] text-slate-800 tracking-tight">作者专区</span>
          <button onClick={() => void catchUp(true)} disabled={busy} className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-500 text-white text-xs font-bold rounded-full shadow-[0_8px_20px_-8px_rgba(244,63,94,0.7)] active:scale-95 transition-transform disabled:opacity-50">
            {busy && <span className="w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            {busy ? '角色赶来中…' : '喊角色来'}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar"><div className="mx-auto w-full max-w-2xl px-4 sm:px-5 pt-5 pb-24 space-y-6">
        {/* 数据总览 */}
        <section className="grid grid-cols-3 gap-2.5 sm:gap-3">
          {statCards.map(s => (
            <div key={s.label} className={`${CARD} px-2 py-4 text-center`}>
              <div className="text-[22px] leading-none font-black text-slate-800 tabular-nums truncate">{s.value}</div>
              <div className="text-[11px] font-bold text-slate-400 tracking-wide mt-1.5">{s.label}</div>
            </div>
          ))}
        </section>

        {/* 账户与打赏收入 */}
        <section className="relative overflow-hidden bg-gradient-to-br from-amber-300 to-rose-300 rounded-[1.75rem] p-5 text-white shadow-[0_14px_32px_-12px_rgba(244,114,182,0.55)]">
          <div className="absolute -top-8 -right-4 w-32 h-32 rounded-full bg-white/15 pointer-events-none" aria-hidden="true" />
          <div className="absolute top-10 right-16 w-16 h-16 rounded-full bg-white/10 pointer-events-none" aria-hidden="true" />
          <div className="relative flex items-end justify-between gap-3">
            <div>
              <div className="text-xs opacity-85 font-bold tracking-wide">兔子币余额</div>
              <div className="text-[32px] leading-tight font-black tabular-nums">🪙 {stats.balance}</div>
            </div>
            <div className="text-right text-xs font-bold leading-relaxed opacity-90 shrink-0">{isNovelTipEnabled() ? <>累计打赏收入 {stats.tipIncome} {CURRENCY_NAME}<br /></> : null}去桌面「商店」买礼物</div>
          </div>
          {isNovelTipEnabled() && stats.recentTips.length > 0 && (
            <div className="relative mt-4 space-y-1.5">
              {stats.recentTips.map(tx => (
                <div key={tx.id} className="flex justify-between gap-3 text-xs font-bold bg-white/20 backdrop-blur-sm rounded-full px-3.5 py-1.5 tabular-nums">
                  <span className="truncate">{tx.detail || tx.label}</span><span>+{tx.amount}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 离线评论开关 */}
        <section className={`${CARD} p-4 sm:p-5 flex items-center justify-between gap-3`}>
          <div>
            <div className="text-sm font-bold text-slate-700">离线时角色也来评论</div>
            <div className="text-xs text-slate-400 mt-0.5">你不上线时，他们会催更、留言；回来打开小说就能看到</div>
          </div>
          <button
            onClick={() => setStore(setOfflineEnabled(!store.offlineEnabled))}
            className={`w-12 h-7 rounded-full shrink-0 transition-colors active:scale-95 ${store.offlineEnabled ? 'bg-rose-500' : 'bg-slate-200'}`}
            aria-label="离线评论开关"
          >
            <span className={`block w-5 h-5 bg-white rounded-full shadow transition-transform ${store.offlineEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </section>

        {/* 角色打卡墙 */}
        <section>
          <div className="flex items-baseline gap-2 mb-3">
            <h3 className={SECTION_TITLE}>角色打卡墙</h3>
            <span className={COUNT_PILL}>今日 {stats.todayCount} 人</span>
          </div>
          {checkins.length === 0 && (
            <div className={EMPTY}>
              <div className="text-sm font-bold text-slate-500 mb-1">还没有角色打卡</div>
              <div className="text-xs leading-relaxed">配置好 API 后点「喊角色来」，他们就会来签到了</div>
            </div>
          )}
          <div className="space-y-2.5">
            {checkins.map(c => (
              <div key={c.id} className={`${CARD} p-3.5 flex gap-3 animate-fade-in`}>
                {avatarOf(c.charId)
                  ? <TokenImg value={avatarOf(c.charId)} className="w-9 h-9 rounded-full object-cover shrink-0 ring-2 ring-slate-50" />
                  : <div className="w-9 h-9 rounded-full bg-rose-100 text-rose-500 flex items-center justify-center text-sm font-black shrink-0">{c.charName[0]}</div>}
                <div className="min-w-0">
                  <div className="text-xs text-slate-400 tabular-nums"><span className="text-[13px] font-bold text-slate-700">{c.charName}</span> · {fmtTime(c.createdAt)} 打卡</div>
                  <div className="text-sm text-slate-700 mt-1 leading-[1.7]">{c.message}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 留言墙 */}
        {guestbook.length > 0 && (
          <section>
            <div className="flex items-baseline gap-2 mb-3">
              <h3 className={SECTION_TITLE}>留言墙</h3>
              <span className={COUNT_PILL}>{guestbook.length} 条</span>
            </div>
            <div className="space-y-2.5">
              {guestbook.map(g => (
                <div key={g.id} className="bg-amber-50 rounded-[1.5rem] border border-amber-100 shadow-[0_10px_30px_-14px_rgba(217,119,6,0.35)] p-3.5 flex gap-3 animate-fade-in">
                  {avatarOf(g.charId)
                    ? <TokenImg value={avatarOf(g.charId)} className="w-9 h-9 rounded-full object-cover shrink-0 ring-2 ring-white/70" />
                    : <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-sm font-black shrink-0">{g.charName[0]}</div>}
                  <div className="min-w-0">
                    <div className="text-xs text-amber-500 tabular-nums"><span className="text-[13px] font-bold text-slate-700">{g.charName}</span> · {fmtTime(g.createdAt)}</div>
                    <div className="text-sm text-slate-700 mt-1 leading-[1.7]">{g.content}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 我的作品 */}
        <section>
          <div className="flex items-baseline gap-2 mb-3">
            <h3 className={SECTION_TITLE}>我的作品</h3>
            <span className={COUNT_PILL}>{novels.length} 本</span>
          </div>
          {novels.length === 0 && (
            <div className={EMPTY}>
              <div className="text-sm font-bold text-slate-500 mb-1">还没有作品</div>
              <div className="text-xs">去书架开一本吧</div>
            </div>
          )}
          <div className="space-y-2.5">
            {novels.map(book => {
              const words = book.segments.reduce((a, s) => a + (s.type === 'story' ? s.content.length : 0), 0);
              const chapters = deriveNovelChapters(book.segments).length;
              const comments = stats.comments.filter(c => c.bookId === book.id).length;
              return (
                <button key={book.id} onClick={() => onOpenBook(book)} className={`w-full ${CARD} p-3.5 text-left flex gap-3.5 active:scale-[0.99] transition-transform`}>
                  <img src={book.coverImage || fallbackCoverDataUrl(book)} alt="" className="w-12 aspect-[3/4] rounded-lg object-cover shrink-0 shadow-[0_6px_16px_-6px_rgba(80,70,120,0.5)]" />
                  <div className="min-w-0 flex-1 py-0.5">
                    <div className="text-[15px] font-bold text-slate-800 leading-snug line-clamp-1">{book.title}</div>
                    <div className="text-[11px] font-bold text-slate-400 mt-1 tabular-nums">{chapters} 章 · {words} 字 · {comments} 条评论</div>
                    {book.summary && <div className="text-xs text-slate-500 mt-1.5 line-clamp-2 leading-relaxed">{book.summary}</div>}
                  </div>
                  <span className="self-center text-slate-300 shrink-0" aria-hidden="true">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 最近评论 */}
        <section>
          <div className="flex items-baseline gap-2 mb-3">
            <h3 className={SECTION_TITLE}>最近评论</h3>
            <span className={COUNT_PILL}>{stats.commentCount} 条</span>
          </div>
          {recentComments.length === 0 && (
            <div className={EMPTY}>
              <div className="text-sm font-bold text-slate-500 mb-1">还没有评论</div>
              <div className="text-xs">更新一章后让角色来评论吧</div>
            </div>
          )}
          <div className="space-y-2.5">
            {recentComments.map(c => (
              <div key={c.id} className={`${CARD} p-3.5 flex gap-3 animate-fade-in`}>
                {avatarOf(c.authorId)
                  ? <TokenImg value={avatarOf(c.authorId)} className="w-9 h-9 rounded-full object-cover shrink-0 ring-2 ring-slate-50" />
                  : <div className="w-9 h-9 rounded-full bg-rose-100 text-rose-500 flex items-center justify-center text-sm font-black shrink-0">{c.authorName[0]}</div>}
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-slate-400 leading-relaxed tabular-nums"><span className="text-[13px] font-bold text-slate-700">{c.authorName}</span> · 《{bookTitle(c.bookId)}》第{c.chapterIndex + 1}章 · {fmtTime(c.createdAt)}</div>
                  {c.tip && isNovelTipEnabled() && <span className="inline-block text-[10px] bg-amber-100 text-amber-600 px-1.5 py-0.5 rounded-full font-bold mt-1.5">🪙 打赏 {c.tip.amount} · {c.tip.item}</span>}
                  <div className="text-sm text-slate-700 mt-1 leading-[1.7]">{c.content}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
        </div>
      </div>
    </div>
  );
};

export default NovelAuthorZone;
