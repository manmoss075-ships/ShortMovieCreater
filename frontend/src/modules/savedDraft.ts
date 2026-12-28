// ブラウザーに残した書きかけを読むための、形の確かめ。Vue も fetch も使わない。
// 残した値は、前の版のものや壊れたもののこともあるので、項目ごとに確かめ、おかしければ捨てるか既定に戻す

import type { Asset, AssetKind, TextStyle } from '../types/api.ts'
import { MAX_TEXT_SIZE, MIN_TEXT_SIZE } from './layoutStyle.ts'

export type Saved = Record<string, unknown>

// 形を変えて前のものを読めなくなったら増やす。項目を足すだけなら、無いときの既定を読むところで決めて、増やさない
const VERSION = 1

// 残す文字列にする
export function serializeDraft(draft: unknown): string {
  return JSON.stringify({ version: VERSION, draft })
}

// 残した文字列から、確かめる前の中身を取り出す。全体が読めない（壊れている、版が違う）なら null
export function openDraft(text: string): Saved | null {
  let saved: unknown
  try {
    saved = JSON.parse(text)
  } catch {
    return null
  }
  return isRecord(saved) && saved.version === VERSION && isRecord(saved.draft) ? saved.draft : null
}

// Vue の reactive なものも含めて、中身だけの写しを作る。JSON にできる値だけに使う
export function plainCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function isRecord(value: unknown): value is Saved {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function within(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && value >= low && value <= high
}

// 範囲の中の数ならその数、違えば fallback
export function numberOr(value: unknown, low: number, high: number, fallback: number): number {
  return within(value, low, high) ? value : fallback
}

// 文字列なら、maxLength 文字までにして返す。違えば空
export function textOf(value: unknown, maxLength = Infinity): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : ''
}

// 選択肢のどれかならその値、違えば fallback
export function choiceOr<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  return choices.find((choice) => choice === value) ?? fallback
}

// 並びの1つずつを読み、読めないもの（null）を除く
export function parseList<T>(value: unknown, parse: (item: Saved) => T | null): T[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item: unknown) => {
    const parsed = isRecord(item) ? parse(item) : null
    return parsed === null ? [] : [parsed]
  })
}

// 素材・動画・台本・ビートのID（バックエンドの ASSET_ID_PATTERN などと同じ）
export function isFileId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}

// 素材・動画のIDで、url がそのファイルを指しているか
export function isFileOf(folder: 'assets' | 'videos', id: unknown, url: unknown): boolean {
  return isFileId(id) && url === `/api/${folder}/${id}/file`
}

// 文字の見た目。形や色がおかしければ null
export function parseTextStyle(value: unknown): TextStyle | null {
  if (!isRecord(value)) return null
  const { color, highlight } = value
  const size = wholeNumber(value.size, MIN_TEXT_SIZE, MAX_TEXT_SIZE)
  if (size === null || !isColor(color) || !(highlight === '' || isColor(highlight))) return null
  return {
    size,
    color,
    family: choiceOr(value.family, ['gothic', 'mincho'], 'gothic'),
    bold: value.bold === true,
    highlight,
    // 前に残したものには無い。付けていないときは項目を足さない
    ...(value.shadow === true ? { shadow: true } : {}),
  }
}

// 数なら、範囲の中の整数にそろえる（入力の途中の「0」や「1000」のために、ほかの見た目まで捨てないように）
export function wholeNumber(value: unknown, low: number, high: number): number | null {
  return typeof value === 'number' ? Math.min(Math.max(Math.round(value), low), high) : null
}

// 色。画面で選ぶと #rrggbb だが、layout.toml には #rgb や色の名前でも書ける
function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(value)
}

// 選んでいた素材。kinds にない種類や、形のおかしいものは null
export function parseAsset(value: unknown, kinds: readonly AssetKind[]): Asset | null {
  if (!isRecord(value) || !isFileOf('assets', value.id, value.url)) return null
  const kind = kinds.find((item) => item === value.kind)
  if (!kind) return null
  return {
    id: value.id as string,
    kind,
    mime_type: textOf(value.mime_type),
    url: value.url as string,
    created_at: textOf(value.created_at),
    title: textOf(value.title),
    artist: textOf(value.artist),
    filename: textOf(value.filename),
  }
}
