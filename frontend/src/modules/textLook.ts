// 字幕と、ずっと出す文字の見た目の選択肢。Vue も fetch も使わない

import type { TextStyle, TextStyles } from '../types/api.ts'
import type { Localized } from './i18n.ts'
import { MAX_TEXT_SIZE, MIN_TEXT_SIZE, toColorInput } from './layoutStyle.ts'
import {
  type CaptionStyle,
  clamp,
  DEFAULT_CAPTION_STYLE,
  type FixedText,
  type FixedTextRole,
  fixedTextStyle,
  MAX_CAPTION_SIZE,
  MIN_CAPTION_SIZE,
  MOVIE_CAPTION,
  type MovieOrientation,
  type SubtitleClip,
  subtitleTextStyle,
} from './movie.ts'

// 見た目を選べる文字。字幕か、ずっと出す文字の役割
export type TextKind = 'subtitle' | FixedTextRole

export const TEXT_LABELS: Record<TextKind, Localized> = {
  subtitle: { en: 'Subtitle', ja: '字幕' },
  title: { en: 'Title', ja: 'タイトル' },
  artist: { en: 'Artist name', ja: 'アーティスト名' },
  bottom: { en: 'Bottom text', ja: '下の文字' },
}

// ---- 見本

// 帯の無い文字は影で、帯のある文字は帯で、映像と見分ける
type Look = Pick<TextStyle, 'color' | 'highlight' | 'shadow'>
export const TEXT_LOOKS: { id: string; label: Localized; look: Look }[] = [
  { id: 'shadow', label: { en: 'Shadow', ja: '影' }, look: { color: '#ffffff', highlight: '', shadow: true } },
  { id: 'yellow', label: { en: 'Yellow band', ja: '黄色の帯' }, look: { color: '#000000', highlight: '#fff837' } },
  // 字幕の既定と同じ、70% の黒
  { id: 'black', label: { en: 'Black band', ja: '黒の帯' }, look: { color: '#ffffff', highlight: '#000000b3' } },
]

// 見本の見た目にする。大きさ・書体はそのまま
export function withLook(style: TextStyle, look: Look): TextStyle {
  const { shadow: _, ...rest } = style
  return { ...rest, ...look }
}

// 今の見た目が、その見本と同じか（帯の濃さの違いは見ない）
export function hasLook(style: TextStyle, look: Look): boolean {
  if (Boolean(style.shadow) !== Boolean(look.shadow) || (style.highlight === '') !== (look.highlight === '')) return false
  return toColorInput(style.color) === look.color && (look.highlight === '' || toColorInput(style.highlight) === toColorInput(look.highlight))
}

// 帯の色を color（#rrggbb）にする。今の帯の濃さは残し、帯が無かったなら字幕の既定の濃さにする
export function withBandColor(style: TextStyle, color: string): TextStyle {
  const alpha = style.highlight === '' ? 'b3' : /^#[0-9a-f]{8}$/i.test(style.highlight) ? style.highlight.slice(7) : ''
  return { ...style, highlight: color + alpha }
}

// ---- 大きさ

// 既定の大きさの何倍か
export const TEXT_SIZES: { id: string; label: Localized; scale: number }[] = [
  { id: 'small', label: { en: 'S', ja: '小' }, scale: 0.75 },
  { id: 'medium', label: { en: 'M', ja: '中' }, scale: 1 },
  { id: 'large', label: { en: 'L', ja: '大' }, scale: 1.25 },
  { id: 'huge', label: { en: 'XL', ja: '特大' }, scale: 1.6 },
]
// 「小さく」「大きく」を1回押したときの割合
const SIZE_STEP = 1.1

// 大きさの範囲。字幕は、画面の外に切れない大きさまで（バックエンドと同じ）
export function sizeLimits(kind: TextKind): { min: number; max: number } {
  return kind === 'subtitle' ? { min: MIN_CAPTION_SIZE, max: MAX_CAPTION_SIZE } : { min: MIN_TEXT_SIZE, max: MAX_TEXT_SIZE }
}

export function clampSize(kind: TextKind, size: number): number {
  const { min, max } = sizeLimits(kind)
  return Math.round(clamp(size, min, max))
}

// 「中」の大きさ。字幕は向きごとの既定、ずっと出す文字は役割ごとの決まった見た目の大きさ
export function mediumSize(kind: TextKind, orientation: MovieOrientation, styles: TextStyles): number {
  return kind === 'subtitle' ? MOVIE_CAPTION[orientation].size : styles[kind].size
}

export function stepSize(kind: TextKind, size: number, direction: 1 | -1): number {
  const next = direction > 0 ? Math.max(size + 1, size * SIZE_STEP) : Math.min(size - 1, size / SIZE_STEP)
  return clampSize(kind, next)
}

// ---- 選んでいる文字

// 字幕と、ずっと出す文字を、同じように扱うための形。key は selectedKey と同じ
export type StageText = { kind: 'subtitle'; key: string; subtitle: SubtitleClip } | { kind: FixedTextRole; key: string; fixed: FixedText }

// 文字の今の見た目
export function lookOf(text: StageText, caption: CaptionStyle, orientation: MovieOrientation, styles: TextStyles): TextStyle {
  return text.kind === 'subtitle' ? subtitleTextStyle(text.subtitle, caption, orientation) : fixedTextStyle(text.fixed, styles)
}

// 決まった見た目に戻したときの style。字幕は、作品全体の見た目を変えてあるなら、はじめの見た目を1つずつ持つ
export function defaultLook(text: StageText, caption: CaptionStyle, orientation: MovieOrientation): TextStyle | null {
  if (text.kind !== 'subtitle') return null
  const plain = subtitleTextStyle({ ...text.subtitle, style: null }, DEFAULT_CAPTION_STYLE, orientation)
  return JSON.stringify(plain) === JSON.stringify(subtitleTextStyle({ ...text.subtitle, style: null }, caption, orientation)) ? null : plain
}
