import { computed } from 'vue'
import { FRAME_STEPS, filmCells, frameStep } from '../modules/filmstrip.ts'
import { pictureOf, ratioOf, useStillFrame, useWantedFrames } from './useVideoFrames.ts'

// 取る順番。見えている帯の使い始めのコマ、見えているコマ、すぐ外のコマの順にする
const RANK_START = 0
const RANK_VISIBLE = 1
const RANK_NEAR = 2
// 手前に開いた画面（front）の帯を、後ろの帯より先に取るための差
const RANK_BEHIND = 10

// 帯に並べるもの。もとの動画（url）の start 秒目から seconds 秒を、1秒 pxPerSecond px・高さ height px で並べる。
// visibleFrom〜visibleTo は、帯の左端から見た、画面に見えている範囲（px）。帯の外にはみ出していてもよい。
// hold が true の間（start をドラッグしている間）は、使い始めの位置のコマを取り直さない
export type Film = {
  url: string
  start: number
  seconds: number
  pxPerSecond: number
  height: number
  visibleFrom: number
  visibleTo: number
  hold?: boolean
  front?: boolean
}

// 動画のコマを、時間に沿って並べる。返す tiles は、並べる絵（picture は blob の URL）と、帯の左端からの位置（px）。
// まだ取れていないところには、近くの取れているコマか、使い始めの位置のコマを出す
export function useFilmstrip(film: () => Film) {
  // コマを用意しておく範囲（px）。見えている範囲の左右に、同じ幅だけ広げる
  const near = computed(() => {
    const { visibleFrom, visibleTo } = film()
    const width = Math.max(0, visibleTo - visibleFrom)
    return { from: visibleFrom - width, to: visibleTo + width }
  })

  function overlaps(from: number, to: number, left: number, right: number): boolean {
    return to > from && right > from && left < to
  }

  function rank(value: number): number {
    return film().front ? value : value + RANK_BEHIND
  }

  const startRank = computed(() => {
    const { seconds, pxPerSecond, visibleFrom, visibleTo } = film()
    const width = seconds * pxPerSecond
    if (overlaps(visibleFrom, visibleTo, 0, width)) return rank(RANK_START)
    return overlaps(near.value.from, near.value.to, 0, width) ? rank(RANK_NEAR) : null
  })
  const startPicture = useStillFrame(() => ({ url: film().url, seconds: film().start, rank: startRank.value, hold: film().hold ?? false }))

  // 縦横比が分かるまで（使い始めのコマを取り始めるまで）は、間隔を決められないので並べない
  const cells = computed(() => {
    const { url, start, seconds, pxPerSecond, height } = film()
    const ratio = ratioOf(url)
    if (ratio === undefined) return []
    const frameWidth = Math.max(1, height * ratio)
    const step = frameStep(pxPerSecond, frameWidth)
    return filmCells({ start, seconds, pxPerSecond, step, frameWidth }, near.value.from, near.value.to)
  })

  useWantedFrames(() => {
    const { url, visibleFrom, visibleTo } = film()
    return cells.value.flatMap(({ seconds, left, width }) => {
      if (seconds === null) return []
      return [{ url, seconds, rank: rank(overlaps(visibleFrom, visibleTo, left, left + width) ? RANK_VISIBLE : RANK_NEAR) }]
    })
  })

  // seconds 秒目に出す絵。取れていなければ、ほかの倍率で取った、すぐ前のコマを使う（使い始めより前のものは使わない）
  function pictureAt(seconds: number | null): string | null {
    if (seconds === null) return startPicture.value
    const { url, start } = film()
    for (const step of FRAME_STEPS) {
      const at = Math.floor(seconds / step) * step
      if (at < start) break
      const picture = pictureOf(url, at)
      if (picture) return picture
    }
    return startPicture.value
  }

  const tiles = computed(() => cells.value.map(({ key, seconds, left, width }) => ({ key, left, width, picture: pictureAt(seconds) })))

  return { tiles }
}
