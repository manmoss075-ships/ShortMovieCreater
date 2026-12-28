import type { FontFamily, TextStyle } from '../types/api.ts'
import type { Localized } from './i18n.ts'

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
