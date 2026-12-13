// 兔子机 · 小说 AI 封面
// 系统里没有现成的生图配置，这里单独存一份（localStorage，不进备份，避免把生图 Key 带进备份包）。
// 地址/密钥留空时跟随全局主对话 API 的地址/密钥，只需填生图模型名（如 gpt-image-1 / flux 等中转站支持的模型）。
// 没配置生图模型、或生成失败时，用渐变 + 书名排版的 SVG 封面兜底，不白屏。
import type { APIConfig } from '../types';

export interface NovelCoverApiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

const COVER_API_KEY = 'tuzi:novel-cover-api:v1';

export function loadNovelCoverApi(): NovelCoverApiConfig {
  try {
    const raw = localStorage.getItem(COVER_API_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<NovelCoverApiConfig>;
      return { baseUrl: p.baseUrl || '', apiKey: p.apiKey || '', model: p.model || '' };
    }
  } catch { /* 坏数据忽略 */ }
  return { baseUrl: '', apiKey: '', model: '' };
}

export function saveNovelCoverApi(cfg: NovelCoverApiConfig): void {
  try { localStorage.setItem(COVER_API_KEY, JSON.stringify(cfg)); } catch { /* 静默 */ }
}

export interface CoverBookInfo {
  title: string;
  subtitle?: string;
  summary?: string;
  worldSetting?: string;
}

interface Palette { from: string; to: string; accent: string; text: string; sub: string; label: string }

const PALETTES: Array<{ keys: string[]; palette: Palette }> = [
  { keys: ['修仙', '仙侠', '玄幻', '宗门', '灵气', '飞升'], palette: { from: '#0f2e2b', to: '#1d5c4d', accent: '#d9c27a', text: '#f5efe0', sub: '#cfe3d8', label: '仙侠' } },
  { keys: ['古言', '宫廷', '王爷', '皇后', '江湖', '武侠', '朝堂'], palette: { from: '#3b1d2a', to: '#7a2e3f', accent: '#e8c39a', text: '#fdf3e7', sub: '#f0d5c0', label: '古风' } },
  { keys: ['末世', '丧尸', '废土', '灾变'], palette: { from: '#1a1a1e', to: '#4a3b2a', accent: '#e07a3f', text: '#f2e9dc', sub: '#cfc4ae', label: '末世' } },
  { keys: ['星际', '机甲', '科幻', '未来', '太空', '赛博'], palette: { from: '#0b1026', to: '#243b7a', accent: '#6fd3e7', text: '#eef4ff', sub: '#b9c8ee', label: '科幻' } },
  { keys: ['悬疑', '推理', '刑侦', '诡异', '恐怖', '灵异'], palette: { from: '#101014', to: '#2c2c38', accent: '#b8b0d8', text: '#eceaf4', sub: '#a9a4c0', label: '悬疑' } },
  { keys: ['重生', '穿越', '系统', '快穿'], palette: { from: '#2a1a4a', to: '#6d3bbf', accent: '#ffd166', text: '#f7f0ff', sub: '#d9c8f5', label: '幻想' } },
  { keys: ['校园', '青梅', '暗恋', '甜', '恋爱', '总裁', '豪门', '婚'], palette: { from: '#f7c8d8', to: '#f28bb4', accent: '#ffffff', text: '#6d2440', sub: '#8a3a58', label: '言情' } },
  { keys: ['都市', '职场', '商战', '娱乐圈'], palette: { from: '#14324a', to: '#2a6b8a', accent: '#ffd166', text: '#f0f7fb', sub: '#bcd9e8', label: '都市' } },
];

const DEFAULT_PALETTES: Palette[] = [
  { from: '#f3e5cf', to: '#e2b98a', accent: '#8a5a2b', text: '#4a3220', sub: '#7a5a3a', label: '小说' },
  { from: '#dcefe2', to: '#9cc7a8', accent: '#2f6b4a', text: '#1f4030', sub: '#3f6b52', label: '小说' },
  { from: '#e3def5', to: '#b3a6e0', accent: '#5a4a9a', text: '#322a5c', sub: '#554a86', label: '小说' },
  { from: '#fde2d0', to: '#f7b98a', accent: '#a85a2b', text: '#5c3620', sub: '#8a5a3a', label: '小说' },
];

function pickPalette(book: CoverBookInfo): Palette {
  const hay = `${book.title} ${book.subtitle || ''} ${book.summary || ''} ${book.worldSetting || ''}`;
  for (const { keys, palette } of PALETTES) {
    if (keys.some(k => hay.includes(k))) return palette;
  }
  let hash = 0;
  for (const ch of book.title || '书') hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return DEFAULT_PALETTES[hash % DEFAULT_PALETTES.length];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 渐变 + 书名排版兜底封面（SVG data URL，体积小，进备份无负担）。 */
export function fallbackCoverDataUrl(book: CoverBookInfo): string {
  const p = pickPalette(book);
  const title = (book.title || '未命名').trim();
  const lines: string[] = [];
  for (let i = 0; i < title.length && lines.length < 4; i += 5) lines.push(title.slice(i, i + 5));
  const titleSvg = lines.map((line, i) =>
    `<text x="300" y="${300 + i * 92}" text-anchor="middle" font-size="76" font-weight="900" fill="${p.text}" font-family="'Noto Serif SC','Songti SC',serif" letter-spacing="4">${esc(line)}</text>`,
  ).join('');
  const sub = (book.subtitle || '').trim().slice(0, 18);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.from}"/><stop offset="1" stop-color="${p.to}"/></linearGradient></defs>`
    + `<rect width="600" height="800" fill="url(#g)"/>`
    + `<circle cx="500" cy="110" r="150" fill="${p.accent}" opacity="0.22"/><circle cx="80" cy="700" r="170" fill="${p.accent}" opacity="0.16"/>`
    + `<rect x="36" y="36" width="528" height="728" fill="none" stroke="${p.accent}" stroke-width="3" opacity="0.75"/>`
    + `<text x="300" y="150" text-anchor="middle" font-size="30" letter-spacing="12" fill="${p.sub}" font-family="sans-serif">${esc(p.label)}</text>`
    + titleSvg
    + (sub ? `<text x="300" y="${330 + lines.length * 92}" text-anchor="middle" font-size="32" fill="${p.sub}" font-family="'Noto Serif SC',serif">${esc(sub)}</text>` : '')
    + `<line x1="220" y1="660" x2="380" y2="660" stroke="${p.accent}" stroke-width="4"/>`
    + `<text x="300" y="712" text-anchor="middle" font-size="26" letter-spacing="8" fill="${p.sub}" font-family="sans-serif">兔子机 · 小说</text>`
    + `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function buildCoverPrompt(book: CoverBookInfo): string {
  const p = pickPalette(book);
  const summary = (book.summary || '').trim().slice(0, 200);
  const world = (book.worldSetting || '').trim().slice(0, 200);
  return [
    `竖版小说封面插画，题材：${p.label}。书名《${book.title}》${book.subtitle ? `，副标题「${book.subtitle}」` : ''}。`,
    summary ? `故事简介：${summary}` : '',
    world ? `世界观氛围：${world}` : '',
    '画面要求：主视觉人物或场景氛围感强，构图留出上方标题区，色彩高级、光影细腻，番茄小说/晋江文学城畅销书封面风格。',
    '不要出现任何文字、字母、水印、logo（书名排版由界面叠加）。',
  ].filter(Boolean).join('\n');
}

/** 把生成的图片压到封面尺寸（宽 640、JPEG），控制备份体积。失败则原样返回。 */
async function compressCover(src: string): Promise<string> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = src;
    });
    const scale = Math.min(1, 640 / img.naturalWidth);
    if (scale >= 1 && src.length < 400_000) return src;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return src;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return src;
  }
}

export interface CoverResult {
  image: string;
  source: 'ai' | 'gradient';
  note?: string;
}

/**
 * 生成封面：配了生图模型就调 OpenAI 兼容 /images/generations；
 * 没配或失败都降级渐变排版封面，并用 note 说明原因（调用方 toast）。
 */
export async function generateNovelCover(book: CoverBookInfo, apiConfig: APIConfig): Promise<CoverResult> {
  const cfg = loadNovelCoverApi();
  const baseUrl = (cfg.baseUrl || apiConfig.baseUrl || '').trim().replace(/\/+$/, '');
  const apiKey = (cfg.apiKey || apiConfig.apiKey || '').trim();
  const model = cfg.model.trim();
  if (!model || !baseUrl) {
    return { image: fallbackCoverDataUrl(book), source: 'gradient', note: '还没配置生图模型，先用渐变排版封面' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({ model, prompt: buildCoverPrompt(book), n: 1, size: '1024x1536', response_format: 'b64_json' }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`生图接口返回 ${res.status}`);
    const data = await res.json() as { data?: Array<{ b64_json?: string; url?: string }> };
    const item = data.data?.[0];
    if (item?.b64_json) {
      const image = await compressCover(`data:image/png;base64,${item.b64_json}`);
      return { image, source: 'ai' };
    }
    if (item?.url) {
      // 远程图可能防盗链/跨域，压缩失败就直接存链接
      const image = await compressCover(item.url);
      return { image, source: 'ai' };
    }
    throw new Error('生图接口没返回图片');
  } catch (e) {
    const msg = e instanceof Error ? e.message : '生图失败';
    return { image: fallbackCoverDataUrl(book), source: 'gradient', note: `${msg}，已用渐变排版封面` };
  }
}
