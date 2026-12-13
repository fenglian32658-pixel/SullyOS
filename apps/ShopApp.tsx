// 兔子机 · 商店（复用存钱罐 AppID.Bank 入口，旧 BankApp 代码保留）
// 虚拟兔子币：礼物商店 / 购物车（可叫角色买）/ 账户明细 / 订单与送礼记录
import React, { useEffect, useMemo, useState } from 'react';
import { useOS } from '../context/OSContext';
import TokenImg from '../components/os/TokenImg';
import { trackEvent } from '../utils/analytics';
import {
  CURRENCY_NAME, GIFT_CATALOG, GIFT_CATEGORIES, giftCategoryName,
  loadWallet, saveWallet, applyTx, walletTotals,
  giftById, cartTotal, affectionOf, addAffection,
  generateGiftReaction, generateCartDecision,
  upcomingBirthdays, birthdayGiftRecommendations, daysUntilBirthday, setBirthday,
  BIRTHDAY_AFFECTION_BONUS,
  type WalletStore, type GiftItem, type ShopOrder, type OrderItem, type GiftCategoryId,
} from '../utils/tuziWallet';

/** 礼物视觉：大 emoji + 渐变底色（不用外链图片）；旧订单找不到目录项时灰底兜底。 */
const GiftVisual: React.FC<{ giftId: string; emoji: string; size?: 'lg' | 'sm' }> = ({ giftId, emoji, size = 'lg' }) => {
  const gift = giftById(giftId);
  return (
    <div
      className={size === 'lg'
        ? 'relative overflow-hidden h-24 rounded-2xl flex items-center justify-center text-5xl mb-3 shadow-inner ring-1 ring-black/5'
        : 'relative overflow-hidden w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 shadow-inner ring-1 ring-black/5'}
      style={{ background: gift?.gradient || 'linear-gradient(135deg,#e2e8f0,#f1f5f9)' }}
    >
      <span aria-hidden className="absolute -right-3 -top-4 w-14 h-14 rounded-full bg-white/25" />
      <span aria-hidden className="absolute -left-2 -bottom-5 w-12 h-12 rounded-full bg-white/20" />
      <span className="relative drop-shadow-sm transition-transform duration-300 group-hover:scale-110">{emoji}</span>
    </div>
  );
};
import { novelId } from '../utils/novelComments';
import { queueChatLinkEvent, isChatLinkEnabled, setChatLinkEnabled } from '../utils/chatLinkEvents';
import { isNovelTipEnabled } from '../utils/novelTipToggle';

type Tab = 'shop' | 'cart' | 'account' | 'records';

const fmtTime = (ts: number) => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const ShopApp: React.FC = () => {
  const { closeApp, characters, apiConfig, userProfile, addToast, updateCharacter } = useOS();
  const [tab, setTab] = useState<Tab>('shop');
  const [wallet, setWallet] = useState<WalletStore>(() => loadWallet());
  const [busy, setBusy] = useState('');
  const [giftTarget, setGiftTarget] = useState<GiftItem | null>(null);
  const [giftCharId, setGiftCharId] = useState<string>('');
  const [giftNote, setGiftNote] = useState('');
  const [lastReaction, setLastReaction] = useState<{ charName: string; message: string; delta: number; refund: number } | null>(null);
  const [askCharId, setAskCharId] = useState<string>('');
  const [category, setCategory] = useState<GiftCategoryId | 'all'>('all');
  const [chatLinkOn, setChatLinkOn] = useState<boolean>(() => isChatLinkEnabled());

  const persist = (store: WalletStore) => { saveWallet(store); setWallet({ ...store }); };

  const appendMemory = (charId: string, summary: string, mood: string) => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    updateCharacter(charId, prev => ({
      memories: [...(prev.memories || []), { id: novelId('mem'), date, summary, mood }],
    }));
  };

  // 离线时角色主动送的礼物：打开商店时把待写记忆补进角色 memories
  useEffect(() => {
    const store = loadWallet();
    if (store.pendingMemories.length) {
      store.pendingMemories.forEach(m => appendMemory(m.charId, m.summary, m.mood));
      store.pendingMemories = [];
      persist(store);
      addToast('有角色在你不在时给你送了礼物，去记录里看看', 'success');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totals = useMemo(() => walletTotals(wallet), [wallet]);
  const cartItems: OrderItem[] = wallet.cart
    .map(item => { const g = giftById(item.giftId); return g ? { giftId: g.id, name: g.name, emoji: g.emoji, price: g.price, qty: item.qty } : null; })
    .filter((x): x is OrderItem => !!x);
  const cartSum = cartTotal(wallet.cart);
  const cartCount = wallet.cart.reduce((a, i) => a + i.qty, 0);
  const birthdaysSoon = upcomingBirthdays(wallet, characters);
  const visibleGifts = category === 'all' ? GIFT_CATALOG : GIFT_CATALOG.filter(g => g.category === category);

  /** 生日一键送礼：打开送礼弹窗并预选角色与生日附言 */
  const openBirthdayGift = (charId: string, gift?: GiftItem) => {
    const pick = gift || birthdayGiftRecommendations(wallet.balance)[0] || GIFT_CATALOG[0];
    setGiftTarget(pick);
    setGiftCharId(charId);
    setGiftNote('生日快乐！');
  };

  const addToCart = (gift: GiftItem) => {
    const store = loadWallet();
    const found = store.cart.find(i => i.giftId === gift.id);
    if (found) found.qty = Math.min(99, found.qty + 1);
    else store.cart.push({ giftId: gift.id, qty: 1 });
    persist(store);
    addToast(`${gift.emoji} ${gift.name} 已加入购物车`, 'success');
  };

  const changeQty = (giftId: string, delta: number) => {
    const store = loadWallet();
    const item = store.cart.find(i => i.giftId === giftId);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) store.cart = store.cart.filter(i => i.giftId !== giftId);
    persist(store);
  };

  /** 直接买给自己（扣余额） */
  const buyForSelf = (gift: GiftItem) => {
    const store = loadWallet();
    if (!applyTx(store, { kind: 'expense', amount: gift.price, label: '买礼物', detail: `${gift.emoji} ${gift.name}（给自己）` })) {
      addToast(`余额不足，还差 ${gift.price - store.balance} ${CURRENCY_NAME}，先挑件便宜点的吧`, 'error');
      return;
    }
    store.orders.unshift({
      id: novelId('ord'), items: [{ giftId: gift.id, name: gift.name, emoji: gift.emoji, price: gift.price, qty: 1 }],
      total: gift.price, payer: 'user', recipient: 'self', status: 'paid', createdAt: Date.now(),
    });
    persist(store);
    trackEvent('商店买礼物');
    addToast(`买下了 ${gift.emoji} ${gift.name}`, 'success');
  };

  /** 送礼给角色：先扣款，角色按设定反应，拒绝/太多了退还，亲密度加减并写记忆 */
  const sendGift = async () => {
    if (!giftTarget || busy) return;
    const char = characters.find(c => c.id === giftCharId) || characters[0];
    if (!char) { addToast('还没有角色，先去神经链接创建吧', 'info'); return; }
    const store = loadWallet();
    if (store.balance < giftTarget.price) {
      addToast(`余额不足，还差 ${giftTarget.price - store.balance} ${CURRENCY_NAME}`, 'error');
      return;
    }
    setBusy(`${char.name} 正在拆礼物…`);
    try {
      const birthdayDays = daysUntilBirthday(store.birthdays[char.id]);
      const reaction = await generateGiftReaction({
        apiConfig, char, user: userProfile, gift: giftTarget, qty: 1,
        total: giftTarget.price, affection: affectionOf(store, char.id), note: giftNote.trim() || undefined,
        birthdayDaysUntil: birthdayDays,
      });
      applyTx(store, { kind: 'expense', amount: giftTarget.price, label: '送礼物', detail: `${giftTarget.emoji} ${giftTarget.name} → ${char.name}`, charId: char.id, charName: char.name });
      if (reaction.refundAmount > 0) {
        applyTx(store, { kind: 'refund', amount: reaction.refundAmount, label: '送礼退还', detail: `${char.name} ${reaction.verdict === 'refuse' ? '拒绝了礼物' : '退回一部分'}`, charId: char.id, charName: char.name });
      }
      const nextAffection = addAffection(store, char.id, reaction.affectionDelta);
      const order: ShopOrder = {
        id: novelId('ord'),
        items: [{ giftId: giftTarget.id, name: giftTarget.name, emoji: giftTarget.emoji, price: giftTarget.price, qty: 1 }],
        total: giftTarget.price, payer: 'user', recipient: 'character',
        charId: char.id, charName: char.name,
        status: reaction.verdict === 'refuse' ? 'refused' : reaction.refundAmount > 0 ? 'partial' : 'paid',
        reaction: reaction.message, verdict: reaction.verdict,
        affectionDelta: reaction.affectionDelta, refundAmount: reaction.refundAmount,
        note: giftNote.trim() || undefined, createdAt: Date.now(),
      };
      store.orders.unshift(order);
      persist(store);
      appendMemory(char.id,
        `对方送了我${giftTarget.emoji}${giftTarget.name}（${giftTarget.price}兔子币）${birthdayDays !== null && birthdayDays <= 3 ? `，这是${birthdayDays === 0 ? '我生日当天' : '提前给我'}的生日礼物，对方记得我的生日` : ''}${giftNote.trim() ? `，附言「${giftNote.trim()}」` : ''}。我的反应：${reaction.message}`,
        'gift');
      // 活人感联动：商店里已显示反应，私聊里延迟偶尔再致谢/吐槽一句，不重复刷屏
      queueChatLinkEvent({ id: `link-${order.id}`, charId: char.id, kind: 'gift_received', detail: `对方送了我${giftTarget.emoji}${giftTarget.name}（${giftTarget.price}兔子币）${giftNote.trim() ? `，附言「${giftNote.trim().slice(0, 40)}」` : ''}，我的反应是：${reaction.message.slice(0, 80)}`, chance: 0.7 });
      setLastReaction({ charName: char.name, message: reaction.message, delta: reaction.affectionDelta, refund: reaction.refundAmount });
      setGiftTarget(null); setGiftNote('');
      trackEvent('商店送礼物');
      addToast(`${char.name} 亲密度 ${reaction.affectionDelta >= 0 ? '+' : ''}${reaction.affectionDelta}（现在 ${nextAffection}）`, 'success');
    } catch (e) {
      addToast(e instanceof Error ? e.message : '送礼失败', 'error');
    } finally { setBusy(''); }
  };

  /** 购物车自己结账 */
  const checkoutSelf = () => {
    if (!cartItems.length) return;
    const store = loadWallet();
    if (!applyTx(store, { kind: 'expense', amount: cartSum, label: '购物车结账', detail: cartItems.map(i => `${i.emoji}${i.name}×${i.qty}`).join('、') })) {
      addToast(`余额不足，还差 ${cartSum - store.balance} ${CURRENCY_NAME}，可以试试叫他买`, 'error');
      return;
    }
    store.orders.unshift({
      id: novelId('ord'), items: cartItems, total: cartSum,
      payer: 'user', recipient: 'self', status: 'paid', createdAt: Date.now(),
    });
    store.cart = [];
    persist(store);
    trackEvent('购物车结账');
    addToast('结账成功，东西都是你的了', 'success');
  };

  /** 叫角色帮买购物车：角色按设定决定，买了扣角色的虚拟钱，不扣用户余额 */
  const askCharToBuy = async () => {
    if (!cartItems.length || busy) return;
    const char = characters.find(c => c.id === askCharId) || characters[0];
    if (!char) { addToast('还没有角色，先去神经链接创建吧', 'info'); return; }
    setBusy(`把购物车发给 ${char.name} 了…`);
    try {
      const store = loadWallet();
      const decision = await generateCartDecision({
        apiConfig, char, user: userProfile, items: cartItems, total: cartSum,
        affection: affectionOf(store, char.id),
      });
      const bought = decision.decision === 'refuse' ? [] : cartItems.filter(i => decision.giftIds.includes(i.giftId));
      const boughtTotal = bought.reduce((a, i) => a + i.price * i.qty, 0);
      const nextAffection = addAffection(store, char.id, decision.affectionDelta);
      const cartOrderId = novelId('ord');
      store.orders.unshift({
        id: cartOrderId, items: bought.length ? bought : cartItems, total: boughtTotal || cartSum,
        payer: 'character', recipient: 'user', charId: char.id, charName: char.name,
        status: decision.decision === 'refuse' ? 'refused' : decision.decision === 'buy_some' ? 'partial' : 'paid',
        reaction: decision.message, affectionDelta: decision.affectionDelta, createdAt: Date.now(),
      });
      if (bought.length) {
        const boughtIds = new Set(bought.map(i => i.giftId));
        store.cart = store.cart.filter(i => !boughtIds.has(i.giftId));
        appendMemory(char.id,
          `对方把购物车发给我让我帮买，我给买了${bought.map(i => `${i.emoji}${i.name}`).join('、')}（花了我 ${boughtTotal} 兔子币）。我说：「${decision.message}」`,
          'gift');
      } else {
        appendMemory(char.id, `对方让我帮买购物车（${cartSum}兔子币），我拒绝了：「${decision.message}」`, 'gift');
      }
      persist(store);
      queueChatLinkEvent({ id: `link-${cartOrderId}`, charId: char.id, kind: 'cart_buy', detail: bought.length ? `对方把购物车发给我，我给买了${bought.map(i => `${i.emoji}${i.name}`).join('、')}（花了我 ${boughtTotal} 兔子币），我说：「${decision.message.slice(0, 80)}」` : `对方让我帮买购物车（${cartSum}兔子币），我拒绝了：「${decision.message.slice(0, 80)}」`, chance: 0.7 });
      setLastReaction({ charName: char.name, message: decision.message, delta: decision.affectionDelta, refund: 0 });
      trackEvent('购物车叫他买');
      addToast(bought.length
        ? `${char.name} 给你买了 ${bought.length} 样，亲密度 ${decision.affectionDelta >= 0 ? '+' : ''}${decision.affectionDelta}（现在 ${nextAffection}）`
        : `${char.name} 拒绝了，亲密度 ${decision.affectionDelta >= 0 ? '+' : ''}${decision.affectionDelta}`,
        bought.length ? 'success' : 'info');
    } catch (e) {
      addToast(e instanceof Error ? e.message : '请求失败', 'error');
    } finally { setBusy(''); }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'shop', label: '礼物商店' },
    { id: 'cart', label: `购物车${cartCount ? ` (${cartCount})` : ''}` },
    { id: 'account', label: '账户' },
    { id: 'records', label: '记录' },
  ];

  return (
    <div className="h-full w-full bg-[#fff9f5] flex flex-col font-sans relative overflow-hidden text-slate-800">
      {/* 顶栏：毛玻璃 + 分段式 Tab（对齐原版 BankApp 的 bg-white/80 backdrop-blur 导航条） */}
      <div className="bg-white/80 backdrop-blur-xl z-20 shrink-0 border-b border-rose-100/80" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2.5">
          <button onClick={closeApp} aria-label="返回"
            className="w-9 h-9 shrink-0 rounded-xl bg-white border border-rose-100 shadow-sm flex items-center justify-center text-slate-600 text-xl leading-none hover:bg-rose-50 active:scale-95 transition-all">‹</button>
          <div className="flex-1 min-w-0 text-center">
            <div className="font-black text-xl leading-none tracking-tight">🐰 商店</div>
            <div className="text-[10px] font-bold text-rose-300 uppercase tracking-widest mt-1">Tuzi Shop</div>
          </div>
          <span className="shrink-0 px-3 py-2 bg-gradient-to-r from-amber-100 to-amber-50 border border-amber-200/70 text-amber-600 text-xs font-black rounded-full shadow-sm tabular-nums">🪙 {wallet.balance} {CURRENCY_NAME}</span>
        </div>
        <div className="px-4 pb-3">
          <div className="flex items-center gap-1 bg-white/80 backdrop-blur-sm rounded-2xl p-1.5 shadow-sm border border-rose-100/80">
            {tabs.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`flex-1 py-2 rounded-xl text-[13px] font-bold tracking-wide transition-all duration-300 active:scale-95 ${tab === t.id ? 'bg-gradient-to-br from-rose-500 to-rose-400 text-white shadow-md shadow-rose-200' : 'text-slate-400 hover:text-slate-600'}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 pb-24">
        {busy && (
          <div className="flex items-center gap-2.5 bg-white/90 backdrop-blur-sm border border-rose-100 shadow-md shadow-rose-100/60 rounded-2xl px-4 py-3 mb-4 animate-fade-in">
            <span className="w-4 h-4 shrink-0 border-2 border-rose-200 border-t-rose-500 rounded-full animate-spin" />
            <span className="text-sm text-rose-500 font-bold">{busy}</span>
          </div>
        )}
        {lastReaction && (
          <div className="relative overflow-hidden bg-gradient-to-br from-rose-50 to-amber-50/60 border border-rose-100 shadow-sm rounded-3xl p-4 mb-4 animate-fade-in">
            <div className="text-[10px] text-rose-400 font-black uppercase tracking-widest">{lastReaction.charName} 的反应 · 亲密度 {lastReaction.delta >= 0 ? '+' : ''}{lastReaction.delta}{lastReaction.refund > 0 ? ` · 退还 ${lastReaction.refund} 币` : ''}</div>
            <div className="text-sm text-slate-700 mt-1.5 leading-relaxed">「{lastReaction.message}」</div>
          </div>
        )}

        {birthdaysSoon.length > 0 && (
          <div className="relative overflow-hidden bg-gradient-to-br from-amber-100 via-rose-50 to-rose-100 border border-amber-200/80 shadow-md shadow-amber-100/70 rounded-3xl p-4 mb-4 animate-fade-in">
            <div aria-hidden className="absolute -right-6 -top-8 w-28 h-28 rounded-full bg-white/40" />
            <div aria-hidden className="absolute -right-1 top-10 w-12 h-12 rounded-full bg-white/30" />
            <div className="relative">
              {birthdaysSoon.map(b => (
                <div key={b.charId} className="mb-3.5 last:mb-0">
                  <div className="font-black text-slate-800 text-[15px] leading-snug">
                    🎂 {b.charName} {b.days === 0 ? '今天生日！' : `还有 ${b.days} 天生日`}（{b.mmdd}）
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">生日送礼亲密度额外 +{BIRTHDAY_AFFECTION_BONUS}，他会记得你记得他的生日</p>
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {birthdayGiftRecommendations(wallet.balance).map(g => (
                      <button key={g.id} onClick={() => openBirthdayGift(b.charId, g)}
                        className="px-2.5 py-1.5 rounded-full bg-white/85 backdrop-blur-sm border border-white shadow-sm text-xs font-bold text-slate-600 tabular-nums hover:bg-white active:scale-95 transition-all">
                        {g.emoji} {g.name} · 🪙{g.price}
                      </button>
                    ))}
                    <button onClick={() => openBirthdayGift(b.charId)}
                      className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-rose-500 to-rose-400 text-white text-xs font-bold shadow-md shadow-rose-200 hover:shadow-lg active:scale-95 transition-all">
                      去送生日礼物
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'shop' && (
          <div className="animate-fade-in">
            <div className="flex gap-1.5 -mx-4 px-4 py-1 mb-3 overflow-x-auto no-scrollbar sticky top-0 z-10 bg-[#fff9f5]/85 backdrop-blur-md">
              <button onClick={() => setCategory('all')}
                className={`shrink-0 px-3.5 py-2 rounded-full text-xs font-bold transition-all active:scale-95 ${category === 'all' ? 'bg-gradient-to-br from-rose-500 to-rose-400 text-white shadow-md shadow-rose-200' : 'bg-white border border-rose-100 text-slate-500 shadow-sm hover:text-slate-700'}`}>
                全部
              </button>
              {GIFT_CATEGORIES.map(c => (
                <button key={c.id} onClick={() => setCategory(c.id)}
                  className={`shrink-0 px-3.5 py-2 rounded-full text-xs font-bold transition-all active:scale-95 ${category === c.id ? 'bg-gradient-to-br from-rose-500 to-rose-400 text-white shadow-md shadow-rose-200' : 'bg-white border border-rose-100 text-slate-500 shadow-sm hover:text-slate-700'}`}>
                  {c.emoji} {c.name}
                </button>
              ))}
            </div>
            {visibleGifts.length === 0 && (
              <div className="text-center py-16 animate-fade-in">
                <div className="text-6xl mb-4 opacity-40">🎁</div>
                <div className="text-sm font-bold text-slate-400">这个分类还没有礼物</div>
                <div className="text-xs text-slate-300 mt-1">换个分类看看吧</div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              {visibleGifts.map(gift => (
                <div key={gift.id} className="group bg-white rounded-3xl border border-rose-100/70 shadow-sm hover:shadow-md transition-shadow p-3.5 flex flex-col">
                  <GiftVisual giftId={gift.id} emoji={gift.emoji} />
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-slate-800 text-sm leading-snug">{gift.name}</div>
                    <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-400 font-black tracking-wide">{giftCategoryName(gift.category)}</span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1 leading-relaxed line-clamp-2 min-h-[2rem]">{gift.desc}</div>
                  <div className="flex items-baseline gap-1 mt-2">
                    <span className="text-amber-500 font-black text-base leading-none tabular-nums">🪙 {gift.price}</span>
                    <span className="text-[10px] text-amber-400/80 font-bold">{CURRENCY_NAME}</span>
                  </div>
                  <div className="mt-auto pt-3 space-y-1.5">
                    <div className="flex gap-1.5">
                      <button onClick={() => addToCart(gift)} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold hover:bg-slate-200/70 active:scale-95 transition-all">加购物车</button>
                      <button onClick={() => buyForSelf(gift)} className="flex-1 py-2 rounded-xl bg-amber-100/80 text-amber-600 text-xs font-bold hover:bg-amber-100 active:scale-95 transition-all">买给自己</button>
                    </div>
                    <button onClick={() => { setGiftTarget(gift); setGiftCharId(characters[0]?.id || ''); }} className="w-full py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-rose-400 text-white text-xs font-black tracking-wide shadow-md shadow-rose-200 hover:shadow-lg active:scale-[0.98] transition-all">送给 TA</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'cart' && (
          <div className="space-y-3 animate-fade-in">
            {cartItems.length === 0 && (
              <div className="text-center py-16 animate-fade-in">
                <div className="text-6xl mb-4 opacity-40">🛒</div>
                <div className="text-sm font-bold text-slate-400">购物车是空的</div>
                <div className="text-xs text-slate-300 mt-1">去商店挑点东西吧</div>
              </div>
            )}
            {cartItems.map(item => (
              <div key={item.giftId} className="bg-white rounded-3xl border border-rose-100/70 shadow-sm hover:shadow-md transition-shadow p-3.5 flex items-center gap-3">
                <GiftVisual giftId={item.giftId} emoji={item.emoji} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-slate-800 text-sm truncate">{item.name}</div>
                  <div className="text-xs text-amber-500 font-bold mt-0.5 tabular-nums">🪙 {item.price} × {item.qty} = {item.price * item.qty}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0 bg-slate-100 rounded-full p-1">
                  <button onClick={() => changeQty(item.giftId, -1)} aria-label="减少数量" className="w-8 h-8 rounded-full bg-white shadow-sm font-black text-slate-500 flex items-center justify-center hover:text-rose-500 active:scale-90 transition-all">−</button>
                  <span className="w-6 text-center font-black text-sm tabular-nums">{item.qty}</span>
                  <button onClick={() => changeQty(item.giftId, 1)} aria-label="增加数量" className="w-8 h-8 rounded-full bg-white shadow-sm font-black text-slate-500 flex items-center justify-center hover:text-rose-500 active:scale-90 transition-all">+</button>
                </div>
              </div>
            ))}
            {cartItems.length > 0 && (
              <>
                <div className="bg-white rounded-3xl border border-rose-100/70 shadow-sm px-4 py-3.5 flex items-baseline justify-between">
                  <span className="text-xs font-black text-slate-400 uppercase tracking-widest">总计</span>
                  <span className="font-black text-slate-800 text-lg tabular-nums">🪙 {cartSum} <span className="text-xs text-slate-400">{CURRENCY_NAME}</span></span>
                </div>
                <button onClick={checkoutSelf} className="w-full py-4 rounded-2xl bg-gradient-to-r from-rose-500 to-rose-400 text-white font-bold text-sm shadow-lg shadow-rose-200 hover:shadow-xl active:scale-[0.98] transition-all tabular-nums">自己结账（余额 {wallet.balance}）</button>
                <div className="bg-white rounded-3xl border border-rose-100/70 shadow-sm p-4">
                  <div className="font-black text-slate-800 text-sm mb-1">叫他买 🥺</div>
                  <p className="text-xs text-slate-400 leading-relaxed mb-3">把购物车发给角色，他按自己的性格决定买不买、买几样，花他的兔子币</p>
                  <div className="flex flex-wrap gap-2 mb-3.5">
                    {characters.map(c => (
                      <button key={c.id} onClick={() => setAskCharId(c.id)}
                        className={`flex items-center gap-1.5 pl-1.5 pr-3 py-1.5 rounded-full text-xs font-bold border transition-all active:scale-95 ${askCharId === c.id || (!askCharId && characters[0]?.id === c.id) ? 'bg-gradient-to-br from-rose-500 to-rose-400 text-white border-rose-400 shadow-md shadow-rose-200' : 'bg-white border-slate-200 text-slate-500 hover:border-rose-200'}`}>
                        <TokenImg value={c.avatar} className="w-5 h-5 rounded-full object-cover ring-1 ring-black/5" />{c.name}
                      </button>
                    ))}
                    {characters.length === 0 && <span className="text-xs text-slate-400">还没有角色</span>}
                  </div>
                  <button onClick={() => void askCharToBuy()} disabled={!!busy || characters.length === 0}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-slate-900 to-slate-700 text-white font-bold text-sm shadow-lg hover:shadow-xl disabled:opacity-50 disabled:shadow-none active:scale-[0.98] disabled:active:scale-100 transition-all flex items-center justify-center gap-2">
                    {busy && <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                    {busy ? '等他回复…' : '发给他，让他买'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'account' && (
          <div className="space-y-4 animate-fade-in">
            <section className="relative overflow-hidden bg-gradient-to-br from-rose-400 via-rose-400 to-amber-300 rounded-3xl p-5 text-white shadow-lg shadow-rose-200/70">
              <div aria-hidden className="absolute -right-8 -top-10 w-36 h-36 rounded-full bg-white/15" />
              <div aria-hidden className="absolute right-14 -bottom-14 w-28 h-28 rounded-full bg-white/10" />
              <div className="relative">
                <div className="text-[10px] opacity-80 font-black uppercase tracking-widest">兔子币余额（虚拟币，不接真实支付）</div>
                <div className="text-[2.5rem] leading-tight font-black mt-1 tabular-nums drop-shadow-sm">🪙 {wallet.balance}</div>
                <div className={`grid ${isNovelTipEnabled() ? 'grid-cols-3' : 'grid-cols-2'} gap-2 mt-3.5`}>
                  <span className="bg-white/20 backdrop-blur-sm rounded-2xl px-2.5 py-2 text-center">
                    <span className="block text-[10px] font-bold opacity-80">累计收入</span>
                    <span className="block text-sm font-black tabular-nums mt-0.5">{totals.income}</span>
                  </span>
                  <span className="bg-white/20 backdrop-blur-sm rounded-2xl px-2.5 py-2 text-center">
                    <span className="block text-[10px] font-bold opacity-80">累计支出</span>
                    <span className="block text-sm font-black tabular-nums mt-0.5">{totals.expense}</span>
                  </span>
                  {isNovelTipEnabled() && (
                  <span className="bg-white/20 backdrop-blur-sm rounded-2xl px-2.5 py-2 text-center">
                    <span className="block text-[10px] font-bold opacity-80">小说打赏收入</span>
                    <span className="block text-sm font-black tabular-nums mt-0.5">{totals.tipIncome}</span>
                  </span>
                  )}
                </div>
              </div>
            </section>
            {characters.length > 0 && (
              <section className="bg-white rounded-3xl border border-rose-100/70 shadow-sm p-4">
                <h3 className="font-black text-slate-800 text-[15px] mb-3.5">角色亲密度</h3>
                <div className="space-y-3">
                  {characters.map(c => (
                    <div key={c.id} className="flex items-center gap-2.5">
                      <TokenImg value={c.avatar} className="w-9 h-9 rounded-full object-cover ring-1 ring-black/5 shrink-0" />
                      <span className="text-sm font-bold text-slate-700 w-20 truncate">{c.name}</span>
                      <div className="flex-1 h-2.5 bg-rose-50 rounded-full overflow-hidden shadow-inner">
                        <div className="h-full bg-gradient-to-r from-rose-400 to-amber-300 rounded-full transition-all duration-500" style={{ width: `${affectionOf(wallet, c.id)}%` }} />
                      </div>
                      <span className="text-xs font-black text-rose-500 w-8 text-right tabular-nums">{affectionOf(wallet, c.id)}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-3.5">送礼、叫他买都会影响亲密度；角色觉得礼物太多/太少/不合适时会拒绝或退还。</p>
              </section>
            )}
            {characters.length > 0 && (
              <section className="bg-white rounded-3xl border border-rose-100/70 shadow-sm p-4">
                <h3 className="font-black text-slate-800 text-[15px] mb-1">🎂 角色生日</h3>
                <p className="text-[11px] text-slate-400 leading-relaxed mb-3.5">原角色档案没有生日，在这里设置（只记月日）。生日当天和提前 3 天打开商店会提醒你送礼，生日送礼亲密度额外 +{BIRTHDAY_AFFECTION_BONUS}。</p>
                <div className="space-y-2.5">
                  {characters.map(c => {
                    const mmdd = wallet.birthdays[c.id] || '';
                    const days = daysUntilBirthday(mmdd);
                    return (
                      <div key={c.id} className="flex items-center gap-2.5">
                        <TokenImg value={c.avatar} className="w-9 h-9 rounded-full object-cover ring-1 ring-black/5 shrink-0" />
                        <span className="text-sm font-bold text-slate-700 w-20 truncate">{c.name}</span>
                        <input type="date" value={mmdd ? `2000-${mmdd}` : ''}
                          onChange={e => {
                            const store = loadWallet();
                            setBirthday(store, c.id, e.target.value ? e.target.value.slice(5) : '');
                            persist(store);
                          }}
                          className="flex-1 min-w-0 rounded-xl bg-[#fff9f5] border border-rose-100 px-2.5 py-2 text-xs text-slate-600 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition-all" />
                        <span className={`text-[11px] font-black w-16 text-right shrink-0 ${days === 0 ? 'text-rose-500' : 'text-slate-400'}`}>
                          {days === null ? '未设置' : days === 0 ? '今天生日🎉' : `还有${days}天`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            <section className="bg-white rounded-3xl border border-rose-100/70 shadow-sm p-4 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-800 text-[15px]">💬 私聊活人感联动</h3>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-1">角色打卡、送礼或帮你买东西后，下次私聊里会偶尔提一句。每角色每天最多 2 条。</p>
              </div>
              <button onClick={() => { const next = !chatLinkOn; setChatLinkEnabled(next); setChatLinkOn(next); addToast(next ? '私聊联动已开启' : '私聊联动已关闭', 'info'); }}
                className={`shrink-0 flex items-center gap-1.5 pl-2 pr-3.5 py-2 rounded-full text-xs font-black active:scale-95 transition-all ${chatLinkOn ? 'bg-gradient-to-r from-rose-500 to-rose-400 text-white shadow-md shadow-rose-200' : 'bg-slate-100 text-slate-400'}`}>
                <span className={`w-2 h-2 rounded-full ${chatLinkOn ? 'bg-white' : 'bg-slate-300'}`} />
                {chatLinkOn ? '已开启' : '已关闭'}
              </button>
            </section>
            <section>
              <h3 className="font-black text-slate-800 text-[15px] mb-2.5 px-0.5">收支明细</h3>
              <div className="space-y-2">
                {wallet.txs.slice(0, 50).map(tx => (
                  <div key={tx.id} className="bg-white rounded-2xl border border-rose-100/70 shadow-sm px-3.5 py-3 flex items-center gap-3">
                    <span className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center text-sm font-black shadow-inner ${tx.kind === 'expense' ? 'bg-slate-100 text-slate-400' : 'bg-emerald-50 text-emerald-500'}`}>{tx.kind === 'expense' ? '−' : '+'}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold text-slate-700 truncate">{tx.label}{tx.detail ? ` · ${tx.detail}` : ''}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{fmtTime(tx.createdAt)}</div>
                    </div>
                    <span className={`font-black text-sm tabular-nums shrink-0 ${tx.kind === 'expense' ? 'text-slate-400' : 'text-emerald-500'}`}>
                      {tx.kind === 'expense' ? '-' : '+'}{tx.amount}
                    </span>
                  </div>
                ))}
                {wallet.txs.length === 0 && (
                  <div className="text-center py-12 animate-fade-in">
                    <div className="text-5xl mb-3 opacity-40">🧾</div>
                    <div className="text-sm font-bold text-slate-400">还没有明细</div>
                    <div className="text-xs text-slate-300 mt-1">收入和支出会出现在这里</div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {tab === 'records' && (
          <div className="space-y-3 animate-fade-in">
            {wallet.orders.length === 0 && (
              <div className="text-center py-16 animate-fade-in">
                <div className="text-6xl mb-4 opacity-40">🎁</div>
                <div className="text-sm font-bold text-slate-400">还没有订单或礼物记录</div>
                <div className="text-xs text-slate-300 mt-1">送出的礼物和订单会出现在这里</div>
              </div>
            )}
            {wallet.orders.map(order => (
              <div key={order.id} className="bg-white rounded-3xl border border-rose-100/70 shadow-sm hover:shadow-md transition-shadow p-4">
                <div className="flex gap-1.5 mb-3">
                  {order.items.map(i => <GiftVisual key={i.giftId} giftId={i.giftId} emoji={i.emoji} size="sm" />)}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-slate-800 text-sm leading-snug">
                    {order.items.map(i => `${i.emoji}${i.name}×${i.qty}`).join('、')}
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-black tracking-wide ${order.status === 'paid' ? 'bg-emerald-50 text-emerald-500' : order.status === 'refused' ? 'bg-slate-100 text-slate-400' : 'bg-amber-50 text-amber-500'}`}>
                    {order.status === 'paid' ? '已完成' : order.status === 'refused' ? '被拒绝' : '部分完成'}
                  </span>
                  <span className="ml-auto text-amber-500 font-black text-[15px] tabular-nums">🪙 {order.total}</span>
                </div>
                <div className="text-xs text-slate-400 leading-relaxed mt-1.5 tabular-nums">
                  {fmtTime(order.createdAt)} · {order.payer === 'character' ? `${order.charName || '角色'} 付的钱` : '你付的钱'}
                  {order.recipient === 'character' && order.charName ? ` · 送给 ${order.charName}` : order.recipient === 'user' ? ' · 送给你' : ' · 给自己'}
                  {order.refundAmount ? ` · 退还 ${order.refundAmount} 币` : ''}
                  {typeof order.affectionDelta === 'number' ? ` · 亲密度 ${order.affectionDelta >= 0 ? '+' : ''}${order.affectionDelta}` : ''}
                </div>
                {order.note && <div className="text-xs text-slate-500 mt-1.5">附言：「{order.note}」</div>}
                {order.reaction && <div className="text-sm text-slate-700 mt-2.5 bg-rose-50/80 border border-rose-100/70 rounded-2xl px-3.5 py-2.5 leading-relaxed">{order.charName}：「{order.reaction}」</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 送礼选角色弹窗 */}
      {giftTarget && (
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm z-30 flex items-end animate-fade-in" onClick={() => setGiftTarget(null)}>
          <div className="bg-white w-full max-h-[92%] overflow-y-auto no-scrollbar rounded-t-[2rem] shadow-2xl px-6 pt-3 pb-10 animate-slide-up" onClick={e => e.stopPropagation()}>
            <div aria-hidden className="w-10 h-1.5 rounded-full bg-slate-200 mx-auto mb-4" />
            <div className="max-w-[180px] mx-auto"><GiftVisual giftId={giftTarget.id} emoji={giftTarget.emoji} /></div>
            <div className="text-center font-black text-slate-800 text-base tabular-nums">{giftTarget.name} · <span className="text-amber-500">🪙 {giftTarget.price}</span></div>
            <p className="text-center text-xs text-slate-400 leading-relaxed mt-1.5 mb-4">送给谁？角色会按自己的性格反应，太贵重可能会拒绝或退还一部分</p>
            {(() => {
              const days = daysUntilBirthday(wallet.birthdays[giftCharId]);
              return days !== null && days <= 3 ? (
                <p className="text-center text-xs font-black text-amber-600 bg-amber-50 border border-amber-100 rounded-full px-3 py-2 mb-3.5">
                  🎂 {days === 0 ? '今天是他的生日' : `还有 ${days} 天是他的生日`}，生日送礼亲密度额外 +{BIRTHDAY_AFFECTION_BONUS}
                </p>
              ) : null;
            })()}
            <div className="flex flex-wrap gap-2 justify-center mb-4">
              {characters.map(c => (
                <button key={c.id} onClick={() => setGiftCharId(c.id)}
                  className={`flex items-center gap-1.5 pl-1.5 pr-3 py-1.5 rounded-full text-sm font-bold border transition-all active:scale-95 ${giftCharId === c.id ? 'bg-gradient-to-br from-rose-500 to-rose-400 text-white border-rose-400 shadow-md shadow-rose-200' : 'bg-white border-slate-200 text-slate-500 hover:border-rose-200'}`}>
                  <TokenImg value={c.avatar} className="w-6 h-6 rounded-full object-cover ring-1 ring-black/5" />{c.name}
                  <span className="text-[10px] opacity-70 tabular-nums">亲密度 {affectionOf(wallet, c.id)}</span>
                </button>
              ))}
              {characters.length === 0 && <span className="text-sm text-slate-400">还没有角色</span>}
            </div>
            <input value={giftNote} onChange={e => setGiftNote(e.target.value)} placeholder="写句附言（可选）"
              className="w-full rounded-2xl bg-[#fff9f5] border border-rose-100 px-4 py-3.5 text-sm text-slate-700 placeholder:text-slate-300 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition-all mb-3" />
            <button onClick={() => void sendGift()} disabled={!!busy || characters.length === 0}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-rose-500 to-rose-400 text-white font-bold text-sm shadow-lg shadow-rose-200 hover:shadow-xl disabled:opacity-50 disabled:shadow-none active:scale-[0.98] disabled:active:scale-100 transition-all flex items-center justify-center gap-2 tabular-nums">
              {busy && <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
              {busy ? '等他拆礼物…' : `送出去（余额 ${wallet.balance}）`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ShopApp;
