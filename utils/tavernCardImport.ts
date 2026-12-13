/**
 * 兔子机：外部角色卡导入解析（酒馆 JSON/PNG、QU PHONE PNG）。
 * 纯解析，不落库、不执行卡内任何内容；所有文本按纯文本处理。
 * 糯米机自有格式不在这里处理，调用方先/后走原有 readShareText 流程。
 */

export type ImportedCardSource = 'tavern-json' | 'tavern-png' | 'quphone-png';

export interface ImportedWorldbookEntry {
    title: string;
    content: string;
    key?: string[];
    keysecondary?: string[];
    constant?: boolean;
    selective?: boolean;
    order?: number;
    position?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
    disable?: boolean;
    probability?: number;
    depth?: number;
}

export interface ImportedWorldbook {
    name: string;
    entries: ImportedWorldbookEntry[];
}

export interface ParsedCharacterCard {
    source: ImportedCardSource;
    sourceLabel: string;
    name: string;
    /** data URL；酒馆 PNG 用图片本体，QU PHONE 用卡内 avatar，JSON 卡可能为空 */
    avatar: string;
    description: string;
    systemPrompt: string;
    worldview?: string;
    tags: string[];
    socialHandle?: string;
    socialBio?: string;
    books: ImportedWorldbook[];
    /** 设定总字数（预览用） */
    settingChars: number;
}

export const MAX_CARD_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 300_000;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function cleanText(value: unknown): string {
    if (typeof value !== 'string') return '';
    // 纯文本处理：去掉 script/style 块，避免把可执行内容带进设定
    const text = value
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .trim();
    return text.length > MAX_TEXT_CHARS ? text.slice(0, MAX_TEXT_CHARS) : text;
}

function stringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter((v): v is string => typeof v === 'string').map(v => v.trim()).filter(Boolean);
}

function isRecord(v: unknown): v is Record<string, any> {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}

function base64ToUtf8(b64: string): string {
    const compact = b64.replace(/\s/g, '');
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
        binary += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return `data:${mime};base64,${btoa(binary)}`;
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
    const DS = (globalThis as any).DecompressionStream;
    if (!DS) throw new Error('这张卡的数据是压缩存放的，当前浏览器不支持解压，请换用酒馆导出的 JSON 卡再试。');
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DS('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

interface PngTextChunk { key: string; value: string }

async function readPngTextChunks(bytes: Uint8Array): Promise<PngTextChunk[]> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const latin1 = new TextDecoder('iso-8859-1');
    const utf8 = new TextDecoder('utf-8', { fatal: false });
    const chunks: PngTextChunk[] = [];
    let offset = 8;
    while (offset + 12 <= bytes.length) {
        const length = view.getUint32(offset);
        const type = latin1.decode(bytes.subarray(offset + 4, offset + 8));
        const dataStart = offset + 8;
        const dataEnd = dataStart + length;
        if (dataEnd + 4 > bytes.length) break;
        const data = bytes.subarray(dataStart, dataEnd);
        try {
            if (type === 'tEXt') {
                const zero = data.indexOf(0);
                if (zero > 0) chunks.push({ key: latin1.decode(data.subarray(0, zero)), value: latin1.decode(data.subarray(zero + 1)) });
            } else if (type === 'zTXt') {
                const zero = data.indexOf(0);
                if (zero > 0) {
                    const inflated = await inflate(data.subarray(zero + 2));
                    chunks.push({ key: latin1.decode(data.subarray(0, zero)), value: latin1.decode(inflated) });
                }
            } else if (type === 'iTXt') {
                const zero = data.indexOf(0);
                if (zero > 0) {
                    const key = latin1.decode(data.subarray(0, zero));
                    const compressionFlag = data[zero + 1];
                    let rest = data.subarray(zero + 3);
                    // language tag \0 translated keyword \0 text
                    const langZero = rest.indexOf(0);
                    rest = langZero >= 0 ? rest.subarray(langZero + 1) : rest;
                    const transZero = rest.indexOf(0);
                    rest = transZero >= 0 ? rest.subarray(transZero + 1) : rest;
                    const raw = compressionFlag === 1 ? await inflate(rest) : rest;
                    chunks.push({ key, value: utf8.decode(raw) });
                }
            }
        } catch (err) {
            if (err instanceof Error && err.message.includes('压缩')) throw err;
            // 单个文本块损坏不拖垮整张卡，跳过继续找
        }
        if (type === 'IEND') break;
        offset = dataEnd + 4;
    }
    return chunks;
}

function mapTavernEntries(rawEntries: unknown): ImportedWorldbookEntry[] {
    if (!Array.isArray(rawEntries)) return [];
    const entries: ImportedWorldbookEntry[] = [];
    for (const raw of rawEntries) {
        if (!isRecord(raw)) continue;
        const content = cleanText(raw.content);
        if (!content) continue;
        const keys = stringArray(raw.keys ?? raw.key);
        const secondary = stringArray(raw.secondary_keys ?? raw.keysecondary);
        const position = typeof raw.position === 'number' && raw.position >= 0 && raw.position <= 6
            ? (raw.position as ImportedWorldbookEntry['position']) : undefined;
        entries.push({
            title: cleanText(raw.name ?? raw.comment) || keys[0] || '未命名条目',
            content,
            key: keys.length ? keys : undefined,
            keysecondary: secondary.length ? secondary : undefined,
            constant: raw.constant === true ? true : undefined,
            selective: raw.selective === true ? true : undefined,
            order: typeof raw.insertion_order === 'number' ? raw.insertion_order
                : typeof raw.order === 'number' ? raw.order : undefined,
            position,
            disable: raw.enabled === false || raw.disable === true ? true : undefined,
            probability: typeof raw.probability === 'number' ? raw.probability : undefined,
            depth: isRecord(raw.extensions) && typeof raw.extensions.depth === 'number' ? raw.extensions.depth : undefined,
        });
    }
    return entries;
}

function composeSetting(sections: Array<[string, string]>): string {
    return sections.filter(([, body]) => body).map(([title, body]) => `【${title}】\n${body}`).join('\n\n');
}

function parseTavern(json: any, source: ImportedCardSource, avatar: string): ParsedCharacterCard | null {
    const data = isRecord(json?.data) ? json.data : json;
    if (!isRecord(data) || typeof data.name !== 'string' || !data.name.trim()) return null;
    const looksTavern = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'character_book']
        .some(k => k in data) || typeof json?.spec === 'string';
    if (!looksTavern) return null;

    const greetings = [cleanText(data.first_mes), ...stringArray(data.alternate_greetings).map(cleanText)].filter(Boolean);
    const systemPrompt = composeSetting([
        ['系统提示', cleanText(data.system_prompt)],
        ['角色描述', cleanText(data.description)],
        ['性格', cleanText(data.personality)],
        ['场景', cleanText(data.scenario)],
        ['对话示例', cleanText(data.mes_example)],
        ['开场白参考', greetings.join('\n\n---\n\n')],
        ['历史后指令', cleanText(data.post_history_instructions)],
    ]);
    const books: ImportedWorldbook[] = [];
    if (isRecord(data.character_book)) {
        const entries = mapTavernEntries(data.character_book.entries);
        if (entries.length) books.push({ name: cleanText(data.character_book.name) || `${data.name.trim()} 的世界书`, entries });
    }
    const creatorNotes = cleanText(data.creator_notes);
    const description = (creatorNotes.split('\n')[0] || cleanText(data.description).split('\n')[0] || '').slice(0, 120);
    return {
        source,
        sourceLabel: source === 'tavern-png' ? '酒馆 PNG 卡' : '酒馆 JSON 卡',
        name: data.name.trim(),
        avatar,
        description,
        systemPrompt,
        worldview: cleanText(data.scenario) || undefined,
        tags: stringArray(data.tags),
        books,
        settingChars: systemPrompt.length,
    };
}

function normalizeAvatar(raw: unknown): string {
    if (typeof raw !== 'string' || !raw) return '';
    if (raw.startsWith('data:image/') || /^https?:\/\//.test(raw)) return raw;
    // 裸 base64 图片
    if (/^[A-Za-z0-9+/=\s]+$/.test(raw) && raw.length > 100) return `data:image/png;base64,${raw.replace(/\s/g, '')}`;
    return '';
}

function parseQuPhone(json: any): ParsedCharacterCard | null {
    if (!isRecord(json) || json.app !== 'QU PHONE' || !isRecord(json.character)) return null;
    const c = json.character;
    const name = cleanText(c.name);
    if (!name) return null;
    const profile = cleanText(c.profileDescription);
    const nickname = cleanText(c.nickname);
    const signature = cleanText(c.signature);
    const systemPrompt = composeSetting([
        ['角色设定', profile],
        ['昵称', nickname && nickname !== name ? nickname : ''],
        ['签名', signature],
    ]);
    const books: ImportedWorldbook[] = [];
    if (Array.isArray(json.worlds)) {
        for (const world of json.worlds) {
            if (!isRecord(world)) continue;
            const entries: ImportedWorldbookEntry[] = [];
            const rawEntries = Array.isArray(world.entries) ? world.entries : [];
            for (const raw of rawEntries) {
                if (typeof raw === 'string') {
                    if (cleanText(raw)) entries.push({ title: '未命名条目', content: cleanText(raw) });
                    continue;
                }
                if (!isRecord(raw)) continue;
                const content = cleanText(raw.content ?? raw.text ?? raw.description ?? raw.value);
                if (!content) continue;
                const keys = stringArray(raw.keys ?? raw.key ?? raw.keywords ?? raw.triggers);
                entries.push({
                    title: cleanText(raw.name ?? raw.title ?? raw.comment) || keys[0] || '未命名条目',
                    content,
                    key: keys.length ? keys : undefined,
                    constant: raw.constant === true || raw.alwaysActive === true ? true : undefined,
                    disable: raw.enabled === false || raw.disable === true ? true : undefined,
                    order: typeof raw.order === 'number' ? raw.order : undefined,
                });
            }
            if (entries.length) books.push({ name: cleanText(world.name) || `${name} 的世界书`, entries });
        }
    }
    return {
        source: 'quphone-png',
        sourceLabel: 'QU PHONE 角色卡',
        name,
        avatar: normalizeAvatar(c.avatar),
        description: signature.slice(0, 120),
        systemPrompt,
        tags: [],
        socialHandle: nickname || undefined,
        socialBio: signature || undefined,
        books,
        settingChars: systemPrompt.length,
    };
}

/**
 * 解析外部角色卡。返回 null 表示不是外部卡（交给糯米机原有流程）；
 * 是外部卡但损坏时抛中文错误，调用方 toast 提示即可，不会白屏。
 */
export async function parseExternalCharacterCard(bytes: Uint8Array, fileName = ''): Promise<ParsedCharacterCard | null> {
    if (bytes.length === 0) throw new Error('文件是空的，请重新选择角色卡文件。');
    if (bytes.length > MAX_CARD_BYTES) throw new Error('文件太大了（超过 20MB），请确认选的是角色卡原文件。');

    const isPng = PNG_SIGNATURE.every((b, i) => bytes[i] === b);
    if (isPng) {
        const chunks = await readPngTextChunks(bytes);
        const byKey = new Map(chunks.map(c => [c.key.toLowerCase(), c.value]));
        if (byKey.has('quphone')) {
            try {
                const parsed = parseQuPhone(JSON.parse(base64ToUtf8(byKey.get('quphone')!)));
                if (parsed) {
                    if (!parsed.avatar) parsed.avatar = bytesToDataUrl(bytes, 'image/png');
                    return parsed;
                }
            } catch { /* 落到统一报错 */ }
            throw new Error('这张 QU PHONE 卡的数据读不出来，可能已损坏，请重新导出再试。');
        }
        const tavernRaw = byKey.get('ccv3') || byKey.get('chara');
        if (tavernRaw) {
            try {
                const parsed = parseTavern(JSON.parse(base64ToUtf8(tavernRaw)), 'tavern-png', bytesToDataUrl(bytes, 'image/png'));
                if (parsed) return parsed;
            } catch { /* 落到统一报错 */ }
            throw new Error('这张酒馆 PNG 卡的数据读不出来，可能已损坏，请重新导出再试。');
        }
        return null; // 普通 PNG / 糯米机分享图，交回原流程
    }

    // JSON 文本
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    if (!text.startsWith('{')) return null;
    let json: any;
    try { json = JSON.parse(text); } catch { return null; }
    if (json?.type === 'sully_character_card') return null; // 糯米机自有格式
    const qu = parseQuPhone(json);
    if (qu) return { ...qu, sourceLabel: 'QU PHONE 角色卡' };
    const tavern = parseTavern(json, 'tavern-json', '');
    if (tavern) return tavern;
    if (/\.json$/i.test(fileName)) {
        throw new Error('这个 JSON 不是能识别的角色卡（支持酒馆 V1/V2/V3、QU PHONE 和糯米机格式）。');
    }
    return null;
}
