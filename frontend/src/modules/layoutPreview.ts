import type { LayoutSettings, Subtitle, TextStyle } from '../types/api.ts'

// 縦型（9:16）の仕上がりを、画面で CSS だけで描くための計算。
// 位置と大きさは、書き出す動画を描くバックエンド（app/layout.py）と同じ式・同じ値（layout.toml）で決める

// 動画全体と中央の動画の枠の大きさ（px）。バックエンドの CANVAS_WIDTH・CANVAS_HEIGHT・VIDEO_HEIGHT と同じ値
export const CANVAS_WIDTH = 1080
export const CANVAS_HEIGHT = 1920
export const VIDEO_HEIGHT = 608

// 中央に画像を置くときの、できあがる動画の長さ（秒）。範囲はバックエンドの MIN/MAX_LAYOUT_IMAGE_SECONDS と同じ
export const DEFAULT_LAYOUT_IMAGE_SECONDS = 5
export const MIN_LAYOUT_IMAGE_SECONDS = 1
export const MAX_LAYOUT_IMAGE_SECONDS = 90

// 書き出しに使うフォント（Noto Sans / Serif CJK JP）と同じ字形のフォントを先に並べる
const FONT_FAMILIES = {
  gothic: "'Noto Sans JP', 'Noto Sans CJK JP', 'Hiragino Sans', sans-serif",
  mincho: "'Noto Serif JP', 'Noto Serif CJK JP', 'Hiragino Mincho ProN', serif",
} as const

// 帯の、文字からはみ出す幅（文字の大きさの何倍か）と角の丸み。バックエンドの _band_padding・_draw_band と同じ値
const BAND_PAD_X = 0.35
const BAND_RADIUS = 0.2
// 帯の上下の端。バックエンドは字形の上下に文字の大きさ×0.15 を足した高さで敷く。
// CSS の背景はフォントの上下の幅いっぱい（約1.45倍）に塗られるので、上下をこの分だけ透明にして高さを合わせる
const BAND_INSET_EM = 0.13

// 文字の影。下へのずれと、ぼかしの広がり（文字の大きさの何倍か）。バックエンドの layout.py の _SHADOWS と同じ値
const SHADOWS = [
  { shift: 0, blur: 0.25 },
  { shift: 0.04, blur: 0.125 },
]

export type Region = { top: number; height: number }

// 上部・中央（動画）・下部の、上端と高さ（px）
export function regionsOf(settings: LayoutSettings): { top: Region; video: Region; bottom: Region } {
  const videoTop = settings.top.height
  const bottomTop = videoTop + VIDEO_HEIGHT
  return {
    top: { top: 0, height: videoTop },
    video: { top: videoTop, height: VIDEO_HEIGHT },
    bottom: { top: bottomTop, height: CANVAS_HEIGHT - bottomTop },
  }
}

// 帯の左右のはみ出し（px）
function bandPaddingX(style: TextStyle): number {
  return Math.round(style.size * BAND_PAD_X)
}

// 文字を折り返す幅（px）。帯を敷くときは、帯が余白にはみ出さないよう、その分だけ狭くする（バックエンドの _text_width と同じ）。
// canvasWidth は動画の幅（Movie の横の動画では 1920）
export function textWidthOf(paddingX: number, style: TextStyle, canvasWidth = CANVAS_WIDTH): number {
  const width = canvasWidth - paddingX * 2
  return style.highlight ? width - bandPaddingX(style) * 2 : width
}

// 1つの文字のかたまりの見た目。行の高さは、文字の大きさ×行の高さの倍率を四捨五入した値（バックエンドと同じ）
export function textCssOf(style: TextStyle, lineSpacing: number, paddingX: number, canvasWidth = CANVAS_WIDTH): Record<string, string> {
  return {
    width: `${textWidthOf(paddingX, style, canvasWidth)}px`,
    fontSize: `${style.size}px`,
    lineHeight: `${Math.round(style.size * lineSpacing)}px`,
    color: style.color,
    fontFamily: FONT_FAMILIES[style.family],
    fontWeight: style.bold ? '700' : '400',
    ...(style.shadow ? { textShadow: SHADOWS.map(({ shift, blur }) => `0 ${shift}em ${blur}em #000`).join(', ') } : {}),
  }
}

// 文字の後ろに敷く帯。帯が無ければ空
export function bandCssOf(style: TextStyle): Record<string, string> {
  if (!style.highlight) return {}
  const inset = `${BAND_INSET_EM}em`
  const color = style.highlight
  return {
    padding: `0 ${bandPaddingX(style)}px`,
    borderRadius: `${BAND_RADIUS}em`,
    background: `linear-gradient(transparent ${inset}, ${color} ${inset}, ${color} calc(100% - ${inset}), transparent calc(100% - ${inset}))`,
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
  }
}

// その時刻（秒）に出ている時間指定の字幕。無ければ null。
// 書き出しの ffmpeg（between(t, 開始, 終了)）と同じく、開始と終了の時刻ちょうども含める
export function subtitleAt(subtitles: Subtitle[], seconds: number): Subtitle | null {
  return subtitles.find((s) => s.text.trim() && s.start_seconds <= seconds && seconds <= s.end_seconds) ?? null
}
