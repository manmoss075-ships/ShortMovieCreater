// 1本の動画から「使うところ」をいくつか選ぶときの計算。Vue も fetch も使わない。
// 範囲は時間の順に並べて持ち、重ならないようにする

import { clamp, MIN_CLIP_SECONDS, snap, SNAP_SECONDS } from './movie.ts'

// 使うところ。もとの動画の start 秒目から end 秒目まで
export type ClipRange = { start: number; end: number }

// これより長い動画の素材を足すときに、使うところを選ぶ画面を開く（秒）
export const PICK_RANGE_SECONDS = 15
// 最初に出す範囲と、「もう1か所選ぶ」で足す範囲の長さ（秒）
export const FIRST_RANGE_SECONDS = 30
export const ADDED_RANGE_SECONDS = 10
// 空いているところがこれより短ければ、範囲を足さない（秒）
const MIN_ADDED_SECONDS = 1

// 選べる終わりの位置。もとの長さを超えないよう、刻みに切り捨てる
export function rangeLimit(sourceSeconds: number): number {
  return Math.max(MIN_CLIP_SECONDS, snap(Math.floor(sourceSeconds / SNAP_SECONDS + 1e-6) * SNAP_SECONDS))
}

// 最初に出す範囲。頭から30秒（短い動画なら全体）
export function firstRange(limit: number): ClipRange {
  return { start: 0, end: Math.min(FIRST_RANGE_SECONDS, limit) }
}

// index 番目の範囲が動ける端。隣の範囲とは重ねられない
function room(ranges: ClipRange[], index: number, limit: number): ClipRange {
  return { start: ranges[index - 1]?.end ?? 0, end: ranges[index + 1]?.start ?? limit }
}

function replaced<T extends ClipRange>(ranges: T[], index: number, change: ClipRange): T[] {
  return ranges.map((range, i) => (i === index ? { ...range, ...change } : range))
}

// index 番目の範囲の端（edge）を at 秒目に動かす
export function moveEdge<T extends ClipRange>(ranges: T[], index: number, edge: 'start' | 'end', at: number, limit: number): T[] {
  const range = ranges[index]
  if (!range) return ranges
  const { start: low, end: high } = room(ranges, index, limit)
  if (edge === 'start') return replaced(ranges, index, { start: snap(clamp(at, low, range.end - MIN_CLIP_SECONDS)), end: range.end })
  return replaced(ranges, index, { start: range.start, end: snap(clamp(at, range.start + MIN_CLIP_SECONDS, high)) })
}

// index 番目の範囲を、長さを変えずに、始まりが start 秒目になるよう動かす
export function moveRange<T extends ClipRange>(ranges: T[], index: number, start: number, limit: number): T[] {
  const range = ranges[index]
  if (!range) return ranges
  const { start: low, end: high } = room(ranges, index, limit)
  const length = range.end - range.start
  const moved = snap(clamp(start, low, high - length))
  return replaced(ranges, index, { start: moved, end: snap(moved + length) })
}

// 足す範囲。at 秒目が空いていればそこから、空いていなければ、いちばん広く空いているところの頭から。
// 入れられるところが無ければ null
export function rangeToAdd(ranges: ClipRange[], at: number, limit: number): ClipRange | null {
  const gaps: ClipRange[] = []
  let from = 0
  for (const range of [...ranges, { start: limit, end: limit }]) {
    if (range.start - from >= MIN_ADDED_SECONDS - 1e-6) gaps.push({ start: from, end: range.start })
    from = range.end
  }
  const start = snap(at)
  const here = gaps.find((gap) => start >= gap.start && gap.end - start >= MIN_ADDED_SECONDS - 1e-6)
  const widest = gaps.reduce<ClipRange | null>((best, gap) => (best && best.end - best.start >= gap.end - gap.start ? best : gap), null)
  const gap = here ? { start, end: here.end } : widest
  return gap && { start: gap.start, end: snap(Math.min(gap.start + ADDED_RANGE_SECONDS, gap.end)) }
}

// 選んだところの合計の長さ（秒）
export function rangesTotal(ranges: ClipRange[]): number {
  return snap(ranges.reduce((sum, range) => sum + range.end - range.start, 0))
}

// at 秒目から再生するときに、鳴らし始める範囲の番号と位置。
// どの範囲にもかからなければ次の範囲の頭から、後ろに範囲が無ければ最初の範囲の頭から
export function playFrom(ranges: ClipRange[], at: number): { index: number; at: number } | null {
  const inside = ranges.findIndex((range) => at >= range.start && at < range.end - MIN_CLIP_SECONDS / 2)
  if (inside >= 0) return { index: inside, at }
  const next = Math.max(0, ranges.findIndex((range) => range.start >= at))
  const range = ranges[next]
  return range ? { index: next, at: range.start } : null
}
