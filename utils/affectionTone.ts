// 兔子机：亲密度影响聊天语气与主动频率。
// 亲密度存在钱包 tuzi:wallet:v1 的 affection（0-100，默认 50）；
// 本模块直接读 localStorage，不 import 钱包模块，避免 context -> wallet -> context 循环。
// 只影响私聊（chat.private）和群聊（group.groupChat）的语气注入；
// 主动频率缩放供私聊联动等本地主动检查使用。开关默认开，用户可在设置聊天区关。
const WALLET_KEY = 'tuzi:wallet:v1';
const SWITCH_KEY = 'tuzi:affection-tone:v1';
const FEEDBACK_KEY = 'tuzi:affection-tone-feedback:v1';

export type AffectionTier = 'stranger' | 'familiar' | 'close' | 'intimate';

export const AFFECTION_TIER_LABEL: Record<AffectionTier, string> = {
  stranger: '陌生',
  familiar: '熟悉',
  close: '亲近',
  intimate: '亲密',
};

/** 四档：<30 陌生 / 30-59 熟悉 / 60-84 亲近 / >=85 亲密。默认 50 落在熟悉。 */
export function affectionTierOf(value: number): AffectionTier {
  if (value >= 85) return 'intimate';
  if (value >= 60) return 'close';
  if (value >= 30) return 'familiar';
  return 'stranger';
}

export function affectionValueOf(charId: string | undefined): number {
  if (!charId) return 50;
  try {
    const raw = localStorage.getItem(WALLET_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { affection?: Record<string, number> };
      const v = p.affection?.[charId];
      if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.min(100, v));
    }
  } catch { /* 静默 */ }
  return 50;
}

/** 开关默认开；只有明确存了 '0' 才关。 */
export function isAffectionToneEnabled(): boolean {
  try { return localStorage.getItem(SWITCH_KEY) !== '0'; } catch { return true; }
}

export function setAffectionToneEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.removeItem(SWITCH_KEY);
    else localStorage.setItem(SWITCH_KEY, '0');
  } catch { /* 静默失败，不白屏 */ }
}

const TIER_RULE: Record<AffectionTier, string> = {
  stranger: '你们还不算熟：语气保持礼貌和分寸，称呼用对方名字或中性称呼，不撒娇、不暧昧、不查岗式关心；关心点到为止，不要自来熟。',
  familiar: '你们已经熟悉：语气自然放松，可以偶尔调侃、开小玩笑，称呼可以亲切一点；关心随口带一句即可，不要过度黏人。',
  close: '你们关系亲近：可以更随意地撒娇、调侃和表达在意，称呼可以更亲昵（符合设定时），会主动关心对方状态、记得对方的小事；但不要每句都腻歪。',
  intimate: '你们非常亲密：语气里有明显的偏爱和默契，可以撒娇、吃醋、说只有你们懂的话，关心更直接具体；亲密感来自细节和例外，不是堆甜言蜜语。',
};

/**
 * 亲密度语气规则：只在私聊/群聊注入，与简洁模式共存
 * （简洁模式管长度，本规则管关系温度；两者冲突时长度听简洁模式）。
 * 核心约束：不违背角色设定——冷淡角色亲密后是「对你例外」，
 * 表现为偶尔的破例和细节，而不是突然变话痨或变性格。
 */
export function affectionToneRuleForScene(scene: string | undefined, charId?: string): string {
  if (scene !== 'chat.private' && scene !== 'group.groupChat') return '';
  if (!isAffectionToneEnabled()) return '';
  const value = affectionValueOf(charId);
  const tier = affectionTierOf(value);
  return `### 关系亲密度（当前${AFFECTION_TIER_LABEL[tier]}，约 ${Math.round(value)}/100）
${TIER_RULE[tier]}
- 以上只调整语气温度，不改变你的性格和设定：冷淡、克制的人亲密后是「对你例外」——偶尔破例、细节上偏心，而不是突然话多或换了个人；热情的人陌生时也要收着点。
- 不要提「亲密度」这个词或分数，不要汇报关系进度，自然演出来即可。`;
}

/**
 * 主动频率倍率：0.4 + 亲密度/100 * 1.2。
 * 亲密度 0 -> 0.4（克制），50 -> 1.0（原样），100 -> 1.6（更主动）。
 * 开关关时恒为 1，不缩放。
 */
export function affectionProactiveMultiplier(charId: string | undefined): number {
  if (!isAffectionToneEnabled()) return 1;
  return 0.4 + (affectionValueOf(charId) / 100) * 1.2;
}

/** 私聊联动每日上限随亲密度：陌生 1 条 / 熟悉·亲近 2 条 / 亲密 3 条。开关关时保持 2。 */
export function affectionChatLinkDailyMax(charId: string | undefined): number {
  if (!isAffectionToneEnabled()) return 2;
  const tier = affectionTierOf(affectionValueOf(charId));
  if (tier === 'stranger') return 1;
  if (tier === 'intimate') return 3;
  return 2;
}

/**
 * 升档反馈防刷：同一角色升到同一档，7 天内只反馈一次。
 * 返回 true 表示这次可以反馈（并已记账）。
 */
export function claimAffectionTierFeedback(charId: string, tier: AffectionTier): boolean {
  if (!isAffectionToneEnabled()) return false;
  try {
    const raw = localStorage.getItem(FEEDBACK_KEY);
    const record = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const key = `${charId}:${tier}`;
    const last = typeof record[key] === 'number' ? record[key] : 0;
    if (Date.now() - last < 7 * 24 * 60 * 60 * 1000) return false;
    record[key] = Date.now();
    localStorage.setItem(FEEDBACK_KEY, JSON.stringify(record));
    return true;
  } catch { return false; }
}
