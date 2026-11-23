import type { FontFamily, TextStyle, TextStyles } from '../types/api.ts'

// 「字幕を細かく設定」で見た目を変えられる文字。並び順どおりに出す
export const STYLE_TARGETS: { id: keyof TextStyles; label: string }[] = [
  { id: 'title', label: 'タイトル' },
  { id: 'artist', label: 'アーティスト名' },
  { id: 'bottom', label: '下部の文字' },
]

// フォントの選択肢。バックエンドでは書体（family）と太字（bold）の組み合わせで持つ
export const FONT_OPTIONS: { id: string; label: string; family: FontFamily; bold: boolean }[] = [
  { id: 'gothic', label: 'ゴシック体', family: 'gothic', bold: false },
  { id: 'gothic-bold', label: 'ゴシック体（太字）', family: 'gothic', bold: true },
  { id: 'mincho', label: '明朝体', family: 'mincho', bold: false },
  { id: 'mincho-bold', label: '明朝体（太字）', family: 'mincho', bold: true },
]

// 文字の大きさの範囲（ピクセル）。バックエンドの TextStyleOverride と同じ値
export const MIN_TEXT_SIZE = 8
export const MAX_TEXT_SIZE = 300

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

// 大きさが範囲の外なら、送る前に理由を返す。問題なければ空文字
export function stylesProblem(styles: TextStyles): string {
  for (const target of STYLE_TARGETS) {
    const size = styles[target.id].size
    if (!Number.isInteger(size) || size < MIN_TEXT_SIZE || size > MAX_TEXT_SIZE) {
      return `${target.label}の文字の大きさは${MIN_TEXT_SIZE}〜${MAX_TEXT_SIZE}の整数にしてください。`
    }
  }
  return ''
}
