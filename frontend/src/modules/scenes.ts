// 場面（映像のクリップ）と字幕を、いっしょに扱うための計算。Vue も fetch も使わない。
// 字幕の時間は、タイムラインの頭からの秒で持つ（つなぎ目を重ねて短くなる分は、書き出すときにバックエンドが引く）。
// 字幕は、始まりの時刻に映っている場面のものとする。別の段の字幕は同じ時間に出せるので、重なりは同じ段の中だけで見る

import {
  DEFAULT_SUBTITLE_SECONDS,
  MAX_MOVIE_SECONDS,
  MAX_SUBTITLE_LENGTH,
  MIN_CLIP_SECONDS,
  snap,
  type SubtitleClip,
  subtitleEnd,
  type VideoClip,
  videoStarts,
  videoTotal,
} from './movie.ts'

// 小数の誤差（秒）
const EPSILON = 1e-6
// 自動で入れる字幕は、これより短くしない。残りがこれより短い場面には入れない（秒）
export const MIN_AUTO_SUBTITLE_SECONDS = 0.8
// 場面を縮めて切れた字幕は、残りがこれより短ければ消す（秒）
const MIN_KEPT_SECONDS = 0.3

// at 秒目に映っている場面の番号。どの場面にもかからなければ -1
export function sceneIndexAt(clips: VideoClip[], at: number): number {
  let start = 0
  for (const [index, clip] of clips.entries()) {
    if (at >= start - EPSILON && at < start + clip.seconds - EPSILON) return index
    start += clip.seconds
  }
  return -1
}

// 字幕を場面ごとに分け、時間の順に並べる。どの場面にもかからないものは rest
export function subtitlesByScene(clips: VideoClip[], subtitles: SubtitleClip[]): { scenes: SubtitleClip[][]; rest: SubtitleClip[] } {
  const scenes: SubtitleClip[][] = clips.map(() => [])
  const rest: SubtitleClip[] = []
  for (const subtitle of [...subtitles].sort((a, b) => a.at - b.at)) (scenes[sceneIndexAt(clips, subtitle.at)] ?? rest).push(subtitle)
  return { scenes, rest }
}

// ---- 場面と一緒に動かす

// 場面の頭から切り落とした長さ（秒）。頭を伸ばしたなら負。
// 画像と、まったく別のところを選び直した動画と、別の映像に入れ替えた場面は、頭から数えた位置を保つので 0
function headCut(before: VideoClip, after: VideoClip): number {
  if (before.source.sourceSeconds === null || before.source.url !== after.source.url) return 0
  const overlaps = after.start < before.start + before.seconds - EPSILON && before.start < after.start + after.seconds - EPSILON
  return overlaps ? after.start - before.start : 0
}

// 同じ段で、出ている時間が重なっているか
function overlap(a: SubtitleClip, b: SubtitleClip): boolean {
  return a.track === b.track && a.at < subtitleEnd(b) - EPSILON && b.at < subtitleEnd(a) - EPSILON
}

// 場面の並びを before から after に変えたときの、字幕の新しい並び。
// 場面を動かす・縮める・消すと、その場面で始まる字幕も同じだけ動く。切り落としたところの字幕と、消した場面の字幕は消える。
// 次の場面までかかる字幕は、次の場面が同じならその重なりを、変わったなら長さを保つ。何も変わらなければ、同じ並びを返す
export function followScenes(before: VideoClip[], after: VideoClip[], subtitles: SubtitleClip[]): SubtitleClip[] {
  const starts = videoStarts(before)
  const nextStarts = videoStarts(after)
  const total = videoTotal(before)
  const nextTotal = videoTotal(after)

  const moved = subtitles.flatMap((subtitle): SubtitleClip[] => {
    const index = sceneIndexAt(before, subtitle.at)
    const scene = before[index]
    // どの場面にもかからない字幕（映像を足す前や、終わりより後ろに置いたもの）は、動かさない
    if (!scene) return [subtitle]
    const nextIndex = after.findIndex((clip) => clip.key === scene.key)
    const next = after[nextIndex]
    if (!next) return []

    const from = subtitle.at - (starts[index] ?? 0) - headCut(scene, next)
    const spill = subtitle.at + subtitle.seconds - (starts[index] ?? 0) - scene.seconds
    let to = from + subtitle.seconds
    if (spill <= EPSILON) to = Math.min(to, next.seconds)
    else if (before[index + 1]?.key === after[nextIndex + 1]?.key) to = next.seconds + spill
    const start = Math.max(from, 0)
    if (start >= next.seconds - EPSILON) return []

    const at = snap((nextStarts[nextIndex] ?? 0) + start)
    let seconds = snap(to - start)
    // 映像の終わりまでに出し終わっていた字幕は、終わりからはみ出させない
    if (subtitleEnd(subtitle) <= total + EPSILON) seconds = Math.min(seconds, snap(nextTotal - at))
    if (seconds < Math.min(MIN_KEPT_SECONDS, subtitle.seconds) - EPSILON) return []
    return at === subtitle.at && seconds === subtitle.seconds ? [subtitle] : [{ ...subtitle, at, seconds }]
  })

  const settled = keepApart(subtitles, moved)
  return settled.length === subtitles.length && settled.every((subtitle, index) => subtitle === subtitles[index]) ? subtitles : settled
}

// 動かした結果、同じ段の中で新しく時間が重なった字幕を離す。前の字幕を、後ろの字幕の始まりまでに縮める。
// もとから重なっていたものは、直すのを利用者に任せて、そのままにする
function keepApart(before: SubtitleClip[], moved: SubtitleClip[]): SubtitleClip[] {
  const original = new Map(before.map((subtitle) => [subtitle.key, subtitle]))
  const fixed = new Map(moved.map((subtitle) => [subtitle.key, subtitle]))
  // 段ごとに、時間の順
  const order = [...moved].sort((a, b) => (a.track === b.track ? a.at - b.at : a.track < b.track ? -1 : 1)).map((subtitle) => subtitle.key)
  for (const [index, key] of order.entries()) {
    const first = fixed.get(key)
    const second = fixed.get(order[index + 1] ?? '')
    if (!first || !second || !overlap(first, second)) continue
    const [a, b] = [original.get(first.key), original.get(second.key)]
    if (a && b && overlap(a, b)) continue
    const seconds = snap(second.at - first.at)
    if (seconds >= MIN_CLIP_SECONDS - EPSILON) fixed.set(first.key, { ...first, seconds })
    else fixed.set(second.key, { ...second, at: snap(subtitleEnd(first)) })
  }
  return moved.map((subtitle) => fixed.get(subtitle.key) ?? subtitle)
}

// key の場面を、字幕ごと複製して、すぐ後ろに置く。keyOf は、複製したものに付ける新しい key を作る。無い場面なら null
export function duplicateScene(
  clips: VideoClip[],
  subtitles: SubtitleClip[],
  key: string,
  keyOf: (prefix: 'video' | 'subtitle') => string,
): { clips: VideoClip[]; subtitles: SubtitleClip[]; key: string } | null {
  const index = clips.findIndex((clip) => clip.key === key)
  const scene = clips[index]
  if (!scene) return null
  // もとの場面から続けて出すので、つなぎ目の切り替えは入れない
  const copy: VideoClip = { ...scene, key: keyOf('video'), transition: 'none', transitionSeconds: null }
  const next = [...clips.slice(0, index + 1), copy, ...clips.slice(index + 1)]
  const end = (videoStarts(clips)[index] ?? 0) + scene.seconds
  const copies = (subtitlesByScene(clips, subtitles).scenes[index] ?? []).map((subtitle) => ({
    ...subtitle,
    key: keyOf('subtitle'),
    // 読み上げた声は、もとの字幕のもの
    spoken: undefined,
    at: snap(subtitle.at + scene.seconds),
    // 次の場面にかかる分は、複製には付けない
    seconds: snap(Math.min(subtitleEnd(subtitle), end) - subtitle.at),
  }))
  // もとの場面の字幕が複製にはみ出すなら、複製の字幕の手前までに縮める
  const followed = keepApart(subtitles, [...followScenes(clips, next, subtitles), ...copies])
  return { clips: next, subtitles: followed, key: copy.key }
}

// ---- 字幕の自動の時間

export type SubtitleSlot = { at: number; seconds: number }

// from 秒目から、until 秒目までの間に入れる字幕の時間。短すぎて入らなければ null
function slotWithin(from: number, until: number): SubtitleSlot | null {
  const at = snap(from)
  const room = Math.min(until, MAX_MOVIE_SECONDS) - at
  if (room < MIN_AUTO_SUBTITLE_SECONDS - EPSILON) return null
  return { at, seconds: snap(Math.min(DEFAULT_SUBTITLE_SECONDS, room)) }
}

// index 番目の場面の、いちばん後ろに書き足す、段 track の字幕の時間。前の字幕のすぐ後ろから2秒で、場面に収まらなければ縮める。
// 入るところが無ければ null（次の場面に書く）
export function slotInScene(clips: VideoClip[], subtitles: SubtitleClip[], track: string, index: number): SubtitleSlot | null {
  const scene = clips[index]
  if (!scene) return null
  const start = videoStarts(clips)[index] ?? 0
  const end = start + scene.seconds
  const from = subtitles.reduce(
    (latest, subtitle) => (subtitle.track === track && subtitle.at < end - EPSILON ? Math.max(latest, subtitleEnd(subtitle)) : latest),
    start,
  )
  return slotWithin(from, end)
}

// 段 track の、from 秒目より後ろで、はじめに空いているところ。場面をまたがず、同じ段の字幕にもぶつからないようにする。無ければ null
export function nextSlot(clips: VideoClip[], subtitles: SubtitleClip[], track: string, from: number): SubtitleSlot | null {
  const ordered = subtitles.filter((subtitle) => subtitle.track === track).sort((a, b) => a.at - b.at)
  const starts = videoStarts(clips)
  for (const [index, scene] of clips.entries()) {
    const start = starts[index] ?? 0
    const end = start + scene.seconds
    let at = Math.max(from, start)
    for (const subtitle of ordered) {
      if (subtitleEnd(subtitle) <= at + EPSILON) continue
      if (subtitle.at >= end - EPSILON) break
      const slot = slotWithin(at, subtitle.at)
      if (slot) return slot
      at = Math.max(at, subtitleEnd(subtitle))
    }
    const slot = slotWithin(at, end)
    if (slot) return slot
  }
  return null
}

// 貼り付けた文章を、字幕にする行に分ける。空の行は除き、長すぎる行は切る
export function subtitleLines(text: string): string[] {
  return text
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .map((line) => line.trim().slice(0, MAX_SUBTITLE_LENGTH))
    .filter((line) => line !== '')
}

// lines を、段 track の from 秒目より後ろの空いているところに、1行ずつ字幕にして入れる。make は、文字と時間から（同じ段の）字幕を作る。
// 入りきらなかった行の数を left で返す
export function insertLines(
  clips: VideoClip[],
  subtitles: SubtitleClip[],
  track: string,
  from: number,
  lines: string[],
  make: (text: string, slot: SubtitleSlot) => SubtitleClip,
  limit: number,
): { subtitles: SubtitleClip[]; added: SubtitleClip[]; left: number } {
  const added: SubtitleClip[] = []
  let at = from
  for (const line of lines) {
    const slot = subtitles.length + added.length < limit ? nextSlot(clips, [...subtitles, ...added], track, at) : null
    if (!slot) break
    added.push(make(line, slot))
    at = slot.at + slot.seconds
  }
  return { subtitles: [...subtitles, ...added], added, left: lines.length - added.length }
}

// 同じ段の、clip のすぐ前（direction が -1）か後ろ（1）の字幕。無ければ null
export function neighborSubtitle(subtitles: SubtitleClip[], clip: SubtitleClip, direction: 1 | -1): SubtitleClip | null {
  const ordered = subtitles.filter((subtitle) => subtitle.track === clip.track).sort((a, b) => a.at - b.at)
  return ordered[ordered.findIndex((subtitle) => subtitle.key === clip.key) + direction] ?? null
}

// 字幕 second を、同じ段の前の字幕 first につなぐ。同じ場面の字幕なら、second の終わりまで出す。長すぎてつなげなければ null
export function joinSubtitles(clips: VideoClip[], first: SubtitleClip, second: SubtitleClip): SubtitleClip | null {
  const text = first.text + second.text
  if (text.length > MAX_SUBTITLE_LENGTH) return null
  const together = second.text !== '' && sceneIndexAt(clips, first.at) === sceneIndexAt(clips, second.at)
  const seconds = together ? snap(Math.max(subtitleEnd(first), subtitleEnd(second)) - first.at) : first.seconds
  return { ...first, text, seconds }
}
