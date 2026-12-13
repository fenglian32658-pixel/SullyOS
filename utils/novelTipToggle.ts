// 兔子机 · 小说打赏开关：默认关闭，用户在「设置 → 聊天」里打开。
// 只管打赏（求打赏入口、离线自动打赏、打赏收入展示、私聊打赏联动）；
// 商店 / 购物车 / 送礼 / 钱包不受影响，已有打赏收入和明细保留不删。
const KEY = 'tuzi:novel-tip:v1';

export function isNovelTipEnabled(): boolean {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setNovelTipEnabled(enabled: boolean): void {
    try {
        if (enabled) localStorage.setItem(KEY, '1');
        else localStorage.removeItem(KEY);
    } catch { /* 本机存储不可用时静默失败，不白屏 */ }
}
