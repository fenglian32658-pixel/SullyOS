// 兔子机：聊天简洁模式。全局开关存本机 localStorage，默认关，用户在设置里自己开；
// 每个角色可单独设置跟随全局 / 开 / 关，默认跟随全局（角色详情页设置）。
// 只影响私聊（chat.private）和群聊（group.groupChat），剧情见面/小说等长文本不受影响。
const KEY = 'tuzi:concise-chat-mode:v1';
const CHAR_KEY = 'tuzi:concise-chat-mode-char:v1';

export type ConciseChatCharMode = 'follow' | 'on' | 'off';

export function isConciseChatModeEnabled(): boolean {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setConciseChatModeEnabled(enabled: boolean): void {
    try {
        if (enabled) localStorage.setItem(KEY, '1');
        else localStorage.removeItem(KEY);
    } catch { /* 本机存储不可用时静默失败，不白屏 */ }
}

function readCharModes(): Record<string, 'on' | 'off'> {
    try {
        const raw = localStorage.getItem(CHAR_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        const out: Record<string, 'on' | 'off'> = {};
        for (const [id, v] of Object.entries(parsed)) {
            if (v === 'on' || v === 'off') out[id] = v;
        }
        return out;
    } catch { return {}; }
}

export function getConciseChatCharMode(charId: string | undefined): ConciseChatCharMode {
    if (!charId) return 'follow';
    return readCharModes()[charId] ?? 'follow';
}

export function setConciseChatCharMode(charId: string, mode: ConciseChatCharMode): void {
    try {
        const modes = readCharModes();
        if (mode === 'follow') delete modes[charId];
        else modes[charId] = mode;
        if (Object.keys(modes).length === 0) localStorage.removeItem(CHAR_KEY);
        else localStorage.setItem(CHAR_KEY, JSON.stringify(modes));
    } catch { /* 静默失败 */ }
}

/** 判定优先级：角色单独开/关 > 全局开关。 */
export function isConciseChatEnabledForChar(charId: string | undefined): boolean {
    const mode = getConciseChatCharMode(charId);
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    return isConciseChatModeEnabled();
}

export const CONCISE_CHAT_RULE = `### 简洁模式（用户已开启，优先级高于表达习惯）
像真人发微信一样聊天，遵守以下规则：
- 一次回复一到三句短句，说完就停，不要写小作文。
- 不复述、不总结对方刚说的话，直接回应内容本身。
- 不重复前面已经说过的内容、口头禅和固定句式；同一意思只说一次。
- 少写心理活动和环境描写，不要每句都带情绪总结或感慨收尾。
- 语气口语、自然，可以留白；没什么可说时一句短话就够，不要硬凑。`;

export function conciseChatRuleForScene(scene: string | undefined, charId?: string): string {
    if (scene !== 'chat.private' && scene !== 'group.groupChat') return '';
    return isConciseChatEnabledForChar(charId) ? CONCISE_CHAT_RULE : '';
}
