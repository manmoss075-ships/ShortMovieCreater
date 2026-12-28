import type { FontFamily, SubtitlePosition, TextStyle } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 「字幕を細かく設定」で見た目を変えられる文字。並び順どおりに出す
export const STYLE_TARGETS: { id: 'title' | 'artist' | 'bottom' | 'subtitle'; label: Localized }[] = [
  { id: 'title', label: { en: 'Title', ja: 'タイトル' } },
  { id: 'artist', label: { en: 'Artist name', ja: 'アーティスト名' } },
  { id: 'bottom', label: { en: 'Bottom text', ja: '下部の文字' } },
  { id: 'subtitle', label: { en: 'Timed subtitles', ja: '時間指定の字幕' } },
]

// 時間指定の字幕を出す場所の選択肢
export const SUBTITLE_POSITIONS: { id: SubtitlePosition; label: Localized }[] = [
  { id: 'center_lower', label: { en: 'Lower part of the center video', ja: '中央の動画の下寄り' } },
  { id: 'center_middle', label: { en: 'Middle of the center video', ja: '中央の動画の真ん中' } },
  { id: 'bottom', label: { en: 'Bottom', ja: '下部' } },
]

// フォントの選択肢。バックエンドでは書体（family）と太字（bold）の組み合わせで持つ
export const FONT_OPTIONS: { id: string; label: Localized; family: FontFamily; bold: boolean }[] = [
  { id: 'gothic', label: { en: 'Sans-serif', ja: 'ゴシック体' }, family: 'gothic', bold: false },
  { id: 'gothic-bold', label: { en: 'Sans-serif (bold)', ja: 'ゴシック体（太字）' }, family: 'gothic', bold: true },
  { id: 'mincho', label: { en: 'Serif', ja: '明朝体' }, family: 'mincho', bold: false },
  { id: 'mincho-bold', label: { en: 'Serif (bold)', ja: '明朝体（太字）' }, family: 'mincho', bold: true },
]

// 文字の大きさの範囲（ピクセル）。バックエンドの TextStyleOverride と同じ値
export const MIN_TEXT_SIZE = 8
export const MAX_TEXT_SIZE = 300

// 下部の文字の上下の位置の範囲（px）。バックエンドの BottomLayer.shift_y と同じ値
export const MIN_SHIFT_Y = -1000
export const MAX_SHIFT_Y = 1000

// 帯を付けたときの、はじめの色
export const DEFAULT_HIGHLIGHT = '#000000'

export function fontIdOf(style: TextStyle): string {
  return FONT_OPTIONS.find((font) => font.family === style.family && font.bold === style.bold)?.id ?? 'gothic'
}

// フォントの選択肢を、その書体と太字にした見た目にする
export function withFont(style: TextStyle, fontId: string): TextStyle {
  const font = FONT_OPTIONS.find((f) => f.id === fontId) ?? FONT_OPTIONS[0]
  return { ...style, family: font.family, bold: font.bold }
}

// 色の入力（<input type="color">）は #rrggbb の小文字しか受け付けないので、その形にそろえる。
// #rgb は #rrggbb に広げ、読めない値は黒にする
export function toColorInput(color: string): string {
  const value = color.trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(value)) return value
  if (/^#[0-9a-f]{3}$/.test(value)) return `#${[...value.slice(1)].map((c) => c + c).join('')}`
  if (/^#[0-9a-f]{8}$/.test(value)) return value.slice(0, 7)
  return '#000000'
}

// 大きさが範囲の外なら、送る前に理由を返す。問題なければ null
export function stylesProblem(styles: Record<(typeof STYLE_TARGETS)[number]['id'], TextStyle>): Localized | null {
  for (const target of STYLE_TARGETS) {
    const size = styles[target.id].size
    if (!Number.isInteger(size) || size < MIN_TEXT_SIZE || size > MAX_TEXT_SIZE) {
      return {
        en: `The text size of ${target.label.en} must be a whole number from ${MIN_TEXT_SIZE} to ${MAX_TEXT_SIZE}.`,
        ja: `${target.label.ja}の文字の大きさは${MIN_TEXT_SIZE}〜${MAX_TEXT_SIZE}の整数にしてください。`,
      }
    }
  }
  return null
}

// 下部の文字の上下の位置が範囲の外なら、理由を返す。問題なければ null
export function shiftProblem(shiftY: number): Localized | null {
  if (!Number.isInteger(shiftY) || shiftY < MIN_SHIFT_Y || shiftY > MAX_SHIFT_Y) {
    return {
      en: `The vertical position of the bottom text must be a whole number from ${MIN_SHIFT_Y} to ${MAX_SHIFT_Y}.`,
      ja: `下部の文字の上下の位置は${MIN_SHIFT_Y}〜${MAX_SHIFT_Y}の整数にしてください。`,
    }
  }
  return null
}
