// YouTube から取り込むときの範囲の決め方

import type { Localized } from './i18n.ts'

// YouTube から取り込む欄を出すか。false にすると、作品の一覧と Import の画面の URL の欄と、メニューの Import を出さない
export const SHOW_YOUTUBE_IMPORT: boolean = true

// 1回で取り込める長さ（秒）。バックエンドの schemas/youtube.py と同じ値
export const MAX_IMPORT_SECONDS = 90
export const MIN_IMPORT_SECONDS = 1

// 最初に選んでおく範囲の長さ（秒）
const INITIAL_SECONDS = 15

export type Range = { start: number; end: number }

// 秒数を「1:05」の形にする（1時間を超えるなら「1:02:05」）
export function formatTime(seconds: number): string {
  const whole = Math.floor(seconds)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = String(whole % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

// 秒数を0.1秒単位で「1:05.3」の形にする（1時間を超えるなら「1:02:05.3」）。範囲の開始・終了に使う
export function formatPreciseTime(seconds: number): string {
  const tenths = Math.round(seconds * 10)
  return `${formatTime(Math.floor(tenths / 10))}.${tenths % 10}`
}

// 入力された時刻を秒数にする。「65.3」「1:05.3」「1:02:05.3」の形を受け付け、読めなければ null
export function parseTime(text: string): number | null {
  const normalized = text
    .trim()
    .replace(/[０-９．：]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  if (!/^\d+(\.\d*)?$|^\d+(:[0-5]?\d){1,2}(\.\d*)?$/.test(normalized)) return null
  const parts = normalized.split(':').map(Number)
  return parts.reduce((total, part) => total * 60 + part, 0)
}

// 動画を読み込んだときに選んでおく範囲。先頭から15秒（短い動画なら全体）
export function initialRange(duration: number): Range {
  return { start: 0, end: Math.min(INITIAL_SECONDS, duration) }
}

// つまみを動かしたあとの範囲。動かした側を優先し、もう一方を押して、
// 「長さが1〜90秒」「0〜動画の長さの中」に収める
export function moveRange(range: Range, handle: 'start' | 'end', seconds: number, duration: number): Range {
  const min = Math.min(MIN_IMPORT_SECONDS, duration)
  const max = Math.min(MAX_IMPORT_SECONDS, duration)
  if (handle === 'start') {
    const start = clamp(seconds, 0, duration - min)
    const end = clamp(range.end, start + min, start + max)
    return { start, end: Math.min(end, duration) }
  }
  const end = clamp(seconds, min, duration)
  const start = clamp(range.start, end - max, end - min)
  return { start: Math.max(start, 0), end }
}

// 範囲の長さを「12秒」の形にする
export function formatLength(range: Range): Localized {
  const length = Math.round((range.end - range.start) * 10) / 10
  return { en: `${length}s`, ja: `${length}秒` }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
