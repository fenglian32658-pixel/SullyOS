// 兔子机：聊天简洁模式。开关存本机 localStorage，默认关，用户在设置里自己开。
// 只影响私聊（chat.private）和群聊（group.groupChat），剧情见面/小说等长文本不受影响。
const KEY = 'tuzi:concise-chat-mode:v1';

export function isConciseChatModeEnabled(): boolean {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setConciseChatModeEnabled(enabled: boolean): void {
    try {
        if (enabled) localStorage.setItem(KEY, '1');
        else localStorage.removeItem(KEY);
    } catch { /* 本机存储不可用时静默失败，不白屏 */ }
}

export const CONCISE_CHAT_RULE = `### 简洁模式（用户已开启，优先级高于表达习惯）
像真人发微信一样聊天，遵守以下规则：
- 一次回复一到三句短句，说完就停，不要写小作文。
- 不复述、不总结对方刚说的话，直接回应内容本身。
- 不重复前面已经说过的内容、口头禅和固定句式；同一意思只说一次。
- 少写心理活动和环境描写，不要每句都带情绪总结或感慨收尾。
- 语气口语、自然，可以留白；没什么可说时一句短话就够，不要硬凑。`;

export function conciseChatRuleForScene(scene: string | undefined): string {
    if (scene !== 'chat.private' && scene !== 'group.groupChat') return '';
    return isConciseChatModeEnabled() ? CONCISE_CHAT_RULE : '';
}
