import React from 'react';
import { AppID } from '../../types';

// 兔子机主题桌面图标 —— 内联 SVG 一套图：彩色瓦片 + 圆润奶油形 + 兔耳点缀 + 各 App 功能符号。
// 统一 viewBox 100、统一描边线宽（STROKE）与圆角线帽；瓦片色比奶油形深一档，
// 小尺寸（桌面约 48px、Dock 更小）下靠大形轮廓 + 强调色辨认；不外链图片。
// 开关在「外观 → 桌面风格 → 兔子机图标」（theme.tuziIcons），关掉恢复原 Phosphor 图标。

const CREAM = '#FFF9F0';
const BROWN = '#6E4F42';
const PINK = '#F28BB4';
const DEEP_PINK = '#D94F86';
// 奶油大形与瓦片之间的柔和描边：只勾轮廓不抢色，避免白形在浅色瓦片/奶油壁纸上糊成一团
const OUTLINE = 'rgba(110,79,66,0.20)';
// 全套统一描边线宽（viewBox 100 下约等于桌面尺寸 2px），细线条元素同宽保证整套齐整
const STROKE = 4.5;

// 每枚图标的瓦片底色（马卡龙色系加深一档，按 App 分色便于辨认；与三套桌面壁纸都不撞色）
export const TUZI_TILE_COLORS: Partial<Record<AppID, string>> = {
  [AppID.Character]: '#B3A8EC',   // 神经链接 薰衣草
  [AppID.MemoryPalace]: '#C4A8E8',// 记忆宫殿 浅紫
  [AppID.Chat]: '#7CC79B',        // Message 薄荷绿
  [AppID.Call]: '#6FC3A9',        // 电话 青绿
  [AppID.GroupChat]: '#EEA9D8',   // 群聊 樱粉紫
  [AppID.FriendFeed]: '#FFAB8F',  // 微博 蜜桃
  [AppID.Date]: '#FF93B8',        // 剧情见面 兔子粉
  [AppID.User]: '#93BCEC',        // 档案 天蓝
  [AppID.Worldbook]: '#8FBE9F',   // 世界书 抹茶
  [AppID.Gallery]: '#F2A65A',     // 相册 杏黄
  [AppID.Novel]: '#F29DB2',       // 小说 玫瑰粉
  [AppID.Bank]: '#EFB93F',        // 商店 奶油黄
  [AppID.Appearance]: '#A9BAD0',  // 外观 雾蓝灰
  [AppID.Settings]: '#C9B8A8',    // 设置 奶茶灰
  [AppID.CharCreatorDev]: '#E3C48F',
};

// 兔耳点缀：两只长耳从图标顶部探出（每枚图标共用，保证整套统一）
const ears = (
  <>
    <ellipse cx="38" cy="16" rx="6.5" ry="16" fill={CREAM} stroke={OUTLINE} strokeWidth="2" transform="rotate(-12 38 16)" />
    <ellipse cx="62" cy="16" rx="6.5" ry="16" fill={CREAM} stroke={OUTLINE} strokeWidth="2" transform="rotate(12 62 16)" />
    <ellipse cx="38" cy="18" rx="2.8" ry="10.5" fill={PINK} transform="rotate(-12 38 18)" />
    <ellipse cx="62" cy="18" rx="2.8" ry="10.5" fill={PINK} transform="rotate(12 62 18)" />
  </>
);

// 兔脸（神经链接 / 群聊等复用）：圆脸 + 眼睛 + 腮红 + 小嘴
const bunnyFace = (cx: number, cy: number, r: number) => (
  <>
    <circle cx={cx} cy={cy} r={r} fill={CREAM} stroke={OUTLINE} strokeWidth="2" />
    <circle cx={cx - r * 0.36} cy={cy - r * 0.08} r={r * 0.13} fill={BROWN} />
    <circle cx={cx + r * 0.36} cy={cy - r * 0.08} r={r * 0.13} fill={BROWN} />
    <circle cx={cx - r * 0.62} cy={cy + r * 0.28} r={r * 0.17} fill={PINK} opacity="0.85" />
    <circle cx={cx + r * 0.62} cy={cy + r * 0.28} r={r * 0.17} fill={PINK} opacity="0.85" />
    <path d={`M${cx - r * 0.18} ${cy + r * 0.34} Q${cx} ${cy + r * 0.52} ${cx + r * 0.18} ${cy + r * 0.34}`}
      stroke={BROWN} strokeWidth={Math.max(3.2, r * 0.14)} fill="none" strokeLinecap="round" />
  </>
);

const heart = (cx: number, cy: number, s: number, fill: string, outlined = false) => (
  <path d={`M${cx} ${cy + s * 0.85} C${cx - s * 1.5} ${cy} ${cx - s * 0.9} ${cy - s} ${cx} ${cy - s * 0.35} C${cx + s * 0.9} ${cy - s} ${cx + s * 1.5} ${cy} ${cx} ${cy + s * 0.85}Z`}
    fill={fill} stroke={outlined ? OUTLINE : 'none'} strokeWidth="2" strokeLinejoin="round" />
);

const glyphs: Partial<Record<AppID, React.ReactNode>> = {
  // 神经链接：兔脸 + 头顶连接节点
  [AppID.Character]: (<>
    {bunnyFace(50, 62, 24)}
    <circle cx="28" cy="34" r="5" fill={DEEP_PINK} /><circle cx="72" cy="34" r="5" fill="#8AC6A8" />
    <path d="M32 38 L44 48 M68 38 L56 48" stroke={BROWN} strokeWidth="4" strokeLinecap="round" strokeDasharray="0.1 7" />
  </>),
  // 记忆宫殿：小宫殿拱门 + 爱心
  [AppID.MemoryPalace]: (<>
    <path d="M24 84 V52 a26 26 0 0 1 52 0 V84Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" />
    <path d="M38 84 V62 a12 12 0 0 1 24 0 V84Z" fill="#B79CE0" />
    {heart(50, 46, 8, DEEP_PINK)}
    <rect x="20" y="84" width="60" height="5" rx="2.5" fill={BROWN} opacity="0.55" />
  </>),
  // Message：对话气泡 + 三点
  [AppID.Chat]: (<>
    <path d="M26 34 H74 a12 12 0 0 1 12 12 v14 a12 12 0 0 1 -12 12 H54 l-8 11 -4 -11 H26 a12 12 0 0 1 -12 -12 V46 a12 12 0 0 1 12 -12Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    <circle cx="35" cy="53" r="5" fill="#5FA877" /><circle cx="50" cy="53" r="5" fill={DEEP_PINK} /><circle cx="65" cy="53" r="5" fill="#5FA877" />
  </>),
  // 电话：听筒 + 声波
  [AppID.Call]: (<>
    <path d="M34 32 c-8 2 -12 10 -9 19 c4 13 16 25 29 29 c9 3 17 -1 19 -9 l-13 -8 -8 7 c-7 -4 -13 -10 -17 -17 l7 -8Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    <path d="M62 34 a16 16 0 0 1 10 12 M62 26 a24 24 0 0 1 16 18" stroke={DEEP_PINK} strokeWidth={STROKE} fill="none" strokeLinecap="round" />
  </>),
  // 群聊：三张小兔脸
  [AppID.GroupChat]: (<>
    {bunnyFace(30, 66, 16)}{bunnyFace(70, 66, 16)}{bunnyFace(50, 52, 19)}
  </>),
  // 微博：火焰动态 + 星芒
  [AppID.FriendFeed]: (<>
    <path d="M50 30 C58 44 70 50 70 66 a20 20 0 1 1 -40 0 c0 -10 6 -15 10 -22 c2 5 5 8 9 9 c-2 -8 -1 -16 1 -23Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    <path d="M50 58 c4 6 8 8 8 13 a8 8 0 1 1 -16 0 c0 -5 4 -7 8 -13Z" fill="#F08A5D" />
    <path d="M76 30 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5Z" fill={DEEP_PINK} />
  </>),
  // 剧情见面：大爱心 + 小爱心
  [AppID.Date]: (<>
    {heart(46, 58, 22, CREAM, true)}
    {heart(46, 58, 13, DEEP_PINK)}
    {heart(74, 38, 7, CREAM, true)}
  </>),
  // 档案：证件卡 + 兔头像
  [AppID.User]: (<>
    <rect x="18" y="36" width="64" height="46" rx="10" fill={CREAM} stroke={OUTLINE} strokeWidth="2" />
    <circle cx="36" cy="54" r="9" fill="#8FB6E8" />
    <path d="M25 76 c2 -8 20 -8 22 0Z" fill="#8FB6E8" />
    <rect x="52" y="48" width="22" height="6" rx="3" fill={BROWN} opacity="0.6" />
    <rect x="52" y="60" width="16" height="6" rx="3" fill={PINK} />
  </>),
  // 世界书：地球 + 书脊
  [AppID.Worldbook]: (<>
    <circle cx="50" cy="60" r="26" fill={CREAM} stroke={OUTLINE} strokeWidth="2" />
    <path d="M24 60 h52 M50 34 c-9 8 -9 44 0 52 c9 -8 9 -44 0 -52Z" stroke="#6FA287" strokeWidth={STROKE} fill="none" />
    <path d="M32 42 c6 4 30 4 36 0 M32 78 c6 -4 30 -4 36 0" stroke="#6FA287" strokeWidth={STROKE} fill="none" strokeLinecap="round" />
  </>),
  // 相册：相框 + 山和太阳
  [AppID.Gallery]: (<>
    <rect x="18" y="34" width="64" height="50" rx="10" fill={CREAM} stroke={OUTLINE} strokeWidth="2" />
    <circle cx="66" cy="48" r="6" fill="#F2B95C" />
    <path d="M24 78 L42 56 L54 68 L62 60 L76 78Z" fill="#8AC6A8" />
  </>),
  // 小说：打开的书 + 爱心书签
  [AppID.Novel]: (<>
    <path d="M50 42 C42 35 28 34 20 38 V80 C28 76 42 77 50 84 C58 77 72 76 80 80 V38 C72 34 58 35 50 42Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    <path d="M50 42 V84" stroke={BROWN} strokeWidth="4" strokeLinecap="round" opacity="0.55" />
    <path d="M28 50 c5 -2 11 -2 15 1 M28 60 c5 -2 11 -2 15 1 M57 51 c4 -3 10 -3 15 -1 M57 61 c4 -3 10 -3 15 -1"
      stroke={PINK} strokeWidth={STROKE} fill="none" strokeLinecap="round" />
    {heart(50, 34, 6, DEEP_PINK)}
  </>),
  // 商店：购物袋 + 爱心
  [AppID.Bank]: (<>
    <path d="M28 44 H72 L76 84 a6 6 0 0 1 -6 7 H30 a6 6 0 0 1 -6 -7Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    <path d="M38 52 V42 a12 12 0 0 1 24 0 v10" stroke={BROWN} strokeWidth={STROKE} fill="none" strokeLinecap="round" />
    {heart(50, 68, 10, DEEP_PINK)}
  </>),
  // 外观：调色盘
  [AppID.Appearance]: (<>
    <path d="M50 34 C70 34 84 46 84 60 C84 70 76 72 70 72 C64 72 62 77 65 81 C67 85 63 88 56 88 C34 88 16 76 16 60 C16 45 31 34 50 34Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    <circle cx="36" cy="52" r="6" fill={DEEP_PINK} /><circle cx="54" cy="46" r="6" fill="#F2B95C" />
    <circle cx="68" cy="58" r="6" fill="#8AC6A8" /><circle cx="38" cy="68" r="6" fill="#8FB6E8" />
  </>),
  // 设置：齿轮 + 粉心
  [AppID.Settings]: (<>
    <path d="M50 30 l6 8 10 -3 1 10 10 3 -4 9 7 7 -9 5 1 10 -11 -1 -5 9 -6 -8 -10 3 -1 -10 -10 -3 4 -9 -7 -7 9 -5 -1 -10 11 1Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    <circle cx="50" cy="59" r="11" fill={PINK} />
    {heart(50, 59, 6, CREAM)}
  </>),
  // 捏脸·开发（仅开发模式）：扳手
  [AppID.CharCreatorDev]: (<>
    <path d="M64 32 a14 14 0 0 0 -18 18 L28 68 a8 8 0 1 0 12 12 l18 -18 a14 14 0 0 0 18 -18 l-11 11 -10 -3 -3 -10Z" fill={CREAM} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
  </>),
};

/** 兔子机图标：有对应 App 返回整枚 SVG（兔耳+功能符号），没有返回 null 由调用方回落原图标。 */
export const getTuziIcon = (id: AppID): React.ReactNode | null => {
  const glyph = glyphs[id];
  if (!glyph) return null;
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
      {ears}
      {/* 底部柔影：让奶油形从瓦片上轻轻浮起来 */}
      <ellipse cx="50" cy="90" rx="29" ry="5.5" fill={BROWN} opacity="0.14" />
      {glyph}
      {/* 左上高光：整套统一光源方向，只压一层极淡白光 */}
      <ellipse cx="31" cy="27" rx="25" ry="13" fill="#FFFFFF" opacity="0.16" transform="rotate(-18 31 27)" />
    </svg>
  );
};
