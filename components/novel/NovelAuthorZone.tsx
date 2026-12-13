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
    { label: '打赏收入', value: `🪙${stats.tipIncome}` },
  ];

  return (
    <div className="h-full w-full bg-slate-50 flex flex-col font-sans relative">
      <div className="bg-white/80 backdrop-blur-md z-20 shrink-0 border-b border-slate-100" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="flex items-center justify-between px-6 py-3">
          <button onClick={onBack} className="p-3 -ml-3 rounded-full hover:bg-slate-100 active:scale-95 transition-all">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
          </button>
          <span className="font-black text-2xl text-slate-800 tracking-tight">作者专区</span>
          <button onClick={() => void catchUp(true)} disabled={busy} className="px-3 py-1.5 bg-rose-500 text-white text-xs font-bold rounded-full shadow active:scale-95 transition-transform disabled:opacity-50">
            {busy ? '角色赶来中…' : '喊角色来'}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 pb-24 space-y-5">
        {/* 数据总览 */}
        <section className="grid grid-cols-3 gap-3">
          {statCards.map(s => (
            <div key={s.label} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-3 text-center">
              <div className="text-xl font-black text-slate-800">{s.value}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{s.label}</div>
            </div>
          ))}
        </section>

        {/* 账户与打赏收入 */}
        <section className="bg-gradient-to-br from-amber-300 to-rose-300 rounded-3xl p-4 text-white shadow-sm">
          <div className="flex items-end justify-between">
            <div>
              <div className="text-xs opacity-80 font-bold">兔子币余额</div>
              <div className="text-3xl font-black">🪙 {stats.balance}</div>
            </div>
            <div className="text-right text-xs font-bold opacity-90">累计打赏收入 {stats.tipIncome} {CURRENCY_NAME}<br />去桌面「商店」买礼物</div>
          </div>
          {stats.recentTips.length > 0 && (
            <div className="mt-3 space-y-1">
              {stats.recentTips.map(tx => (
                <div key={tx.id} className="flex justify-between text-xs font-bold bg-white/20 rounded-xl px-3 py-1.5">
                  <span className="truncate">{tx.detail || tx.label}</span><span>+{tx.amount}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 离线评论开关 */}
        <section className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-slate-700">离线时角色也来评论</div>
            <div className="text-xs text-slate-400 mt-0.5">你不上线时，他们会催更、留言；回来打开小说就能看到</div>
          </div>
          <button
            onClick={() => setStore(setOfflineEnabled(!store.offlineEnabled))}
            className={`w-12 h-7 rounded-full shrink-0 transition-colors ${store.offlineEnabled ? 'bg-rose-500' : 'bg-slate-200'}`}
            aria-label="离线评论开关"
          >
            <span className={`block w-5 h-5 bg-white rounded-full shadow transition-transform ${store.offlineEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </section>

        {/* 角色打卡墙 */}
        <section>
          <h3 className="font-black text-slate-800 mb-2">角色打卡墙</h3>
          {checkins.length === 0 && <p className="text-sm text-slate-400 bg-white rounded-2xl border border-slate-100 p-4">还没有角色打卡。配置好 API 后点「喊角色来」，他们就会来签到了。</p>}
          <div className="space-y-2">
            {checkins.map(c => (
              <div key={c.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-3 flex gap-3">
                {avatarOf(c.charId)
                  ? <TokenImg value={avatarOf(c.charId)} className="w-9 h-9 rounded-full object-cover shrink-0" />
                  : <div className="w-9 h-9 rounded-full bg-rose-100 text-rose-500 flex items-center justify-center text-sm font-black shrink-0">{c.charName[0]}</div>}
                <div className="min-w-0">
                  <div className="text-xs text-slate-400"><span className="font-bold text-slate-600">{c.charName}</span> · {fmtTime(c.createdAt)} 打卡</div>
                  <div className="text-sm text-slate-700 mt-0.5 leading-relaxed">{c.message}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 留言墙 */}
        {guestbook.length > 0 && (
          <section>
            <h3 className="font-black text-slate-800 mb-2">留言墙</h3>
            <div className="space-y-2">
              {guestbook.map(g => (
                <div key={g.id} className="bg-amber-50 rounded-2xl border border-amber-100 p-3 flex gap-3">
                  {avatarOf(g.charId)
                    ? <TokenImg value={avatarOf(g.charId)} className="w-9 h-9 rounded-full object-cover shrink-0" />
                    : <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-sm font-black shrink-0">{g.charName[0]}</div>}
                  <div className="min-w-0">
                    <div className="text-xs text-amber-500"><span className="font-bold text-slate-600">{g.charName}</span> · {fmtTime(g.createdAt)}</div>
                    <div className="text-sm text-slate-700 mt-0.5 leading-relaxed">{g.content}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 我的作品 */}
        <section>
          <h3 className="font-black text-slate-800 mb-2">我的作品</h3>
          {novels.length === 0 && <p className="text-sm text-slate-400 bg-white rounded-2xl border border-slate-100 p-4">还没有作品，去书架开一本吧。</p>}
          <div className="space-y-2">
            {novels.map(book => {
              const words = book.segments.reduce((a, s) => a + (s.type === 'story' ? s.content.length : 0), 0);
              const chapters = deriveNovelChapters(book.segments).length;
              const comments = stats.comments.filter(c => c.bookId === book.id).length;
              return (
                <button key={book.id} onClick={() => onOpenBook(book)} className="w-full bg-white rounded-2xl border border-slate-100 shadow-sm p-4 text-left active:scale-[0.99] transition-transform">
                  <div className="font-bold text-slate-800">{book.title}</div>
                  <div className="text-xs text-slate-400 mt-1">{chapters} 章 · {words} 字 · {comments} 条评论</div>
                  {book.summary && <div className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">{book.summary}</div>}
                </button>
              );
            })}
          </div>
        </section>

        {/* 最近评论 */}
        <section>
          <h3 className="font-black text-slate-800 mb-2">最近评论</h3>
          {recentComments.length === 0 && <p className="text-sm text-slate-400 bg-white rounded-2xl border border-slate-100 p-4">还没有评论，更新一章后让角色来评论吧。</p>}
          <div className="space-y-2">
            {recentComments.map(c => (
              <div key={c.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-3">
                <div className="text-xs text-slate-400"><span className="font-bold text-slate-600">{c.authorName}</span> · 《{bookTitle(c.bookId)}》第{c.chapterIndex + 1}章 · {fmtTime(c.createdAt)}</div>
                {c.tip && <span className="inline-block text-[10px] bg-amber-100 text-amber-600 px-1.5 py-0.5 rounded-full font-bold mt-1">🪙 打赏 {c.tip.amount} · {c.tip.item}</span>}
                <div className="text-sm text-slate-700 mt-0.5 leading-relaxed">{c.content}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export default NovelAuthorZone;
