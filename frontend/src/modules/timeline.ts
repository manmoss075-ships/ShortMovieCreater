// Beat Editor の Timeline の、時間と画面の位置の変換と、目盛り・拡大縮小の計算。
// 時間の単位は「拍」を基本にし、小節・マス（32分音符）・秒とは、ここの関数で行き来する。
// 画面の位置（px）は、Timeline の左端（1小節目の頭）からの横の距離

import { STEPS_PER_BAR, STEPS_PER_BEAT } from './beat.ts'

// 1小節の拍の数（4/4拍子）
export const BEATS_PER_BAR = STEPS_PER_BAR / STEPS_PER_BEAT

// 拡大・縮小の範囲。1拍を何 px で描くか。1拍は8マス（32分音符）なので、既定で1マス12px
export const MIN_PX_PER_BEAT = 40
export const MAX_PX_PER_BEAT = 256
export const DEFAULT_PX_PER_BEAT = 96
// 1マスの幅がこれより細いと、マスを押して打ち込めないようにする（見るだけ）
export const MIN_EDITABLE_STEP_PX = 10
// 1マスの幅がこれ以上あれば、点いているマスに音の高さを書く
export const STEP_NOTE_MIN_PX = 26
// ボタン1回・ホイール1段の拡大・縮小の倍率
export const ZOOM_FACTOR = 1.25

// Timeline に出す小節の数の最小と、アレンジの後ろに足す余白の小節の数
export const MIN_TIMELINE_BARS = 8
export const TIMELINE_MARGIN_BARS = 4

// アレンジの長さ（マスの数）から、Timeline に出す小節の数を決める。いちばん後ろの Clip の先に少し余白を足す
export function timelineBars(lengthSteps: number): number {
  return Math.max(MIN_TIMELINE_BARS, Math.ceil(lengthSteps / STEPS_PER_BAR) + TIMELINE_MARGIN_BARS)
}

// 1拍の幅がこれより狭いと、拍の目盛りは線だけにして番号を省く。さらに狭いと線も省く
const BEAT_LABEL_MIN_PX = 28
const BEAT_LINE_MIN_PX = 10
// 1小節の幅がこれより狭いと、小節の番号を間引く
const BAR_LABEL_MIN_PX = 36

// ---- 時間どうしの変換

export function barsToBeats(bars: number): number {
  return bars * BEATS_PER_BAR
}

export function beatsToBars(beats: number): number {
  return beats / BEATS_PER_BAR
}

export function stepsToBeats(steps: number): number {
  return steps / STEPS_PER_BEAT
}

export function beatsToSteps(beats: number): number {
  return beats * STEPS_PER_BEAT
}

export function beatsToSeconds(beats: number, bpm: number): number {
  return (beats * 60) / bpm
}

export function secondsToBeats(seconds: number, bpm: number): number {
  return (seconds * bpm) / 60
}

// ---- 時間と画面の位置（px）の変換

export function beatsToPx(beats: number, pxPerBeat: number): number {
  return beats * pxPerBeat
}

export function pxToBeats(px: number, pxPerBeat: number): number {
  return px / pxPerBeat
}

export function barsToPx(bars: number, pxPerBeat: number): number {
  return beatsToPx(barsToBeats(bars), pxPerBeat)
}

export function pxToBars(px: number, pxPerBeat: number): number {
  return beatsToBars(pxToBeats(px, pxPerBeat))
}

export function secondsToPx(seconds: number, bpm: number, pxPerBeat: number): number {
  return beatsToPx(secondsToBeats(seconds, bpm), pxPerBeat)
}

export function pxToSeconds(px: number, bpm: number, pxPerBeat: number): number {
  return beatsToSeconds(pxToBeats(px, pxPerBeat), bpm)
}

// px の移動を、マスの数にして吸着させる。grid はそろえるマスの数（1拍なら8、1マスなら1）
export function pxToSnappedSteps(px: number, pxPerBeat: number, grid: number): number {
  const steps = beatsToSteps(pxToBeats(px, pxPerBeat))
  return grid > 1 ? Math.round(steps / grid) * grid : Math.round(steps)
}

// Timeline の左端からの px の位置を、その位置のマスにする（吸着させず、そのマスの頭にそろえる）
export function pxToStep(px: number, pxPerBeat: number): number {
  return Math.max(0, Math.floor(beatsToSteps(pxToBeats(px, pxPerBeat))))
}

// 1マスの幅（px）
export function stepPx(pxPerBeat: number): number {
  return pxPerBeat / STEPS_PER_BEAT
}

// その拡大の度合いで、マスを押して打ち込めるか
export function stepsEditable(pxPerBeat: number): boolean {
  return stepPx(pxPerBeat) >= MIN_EDITABLE_STEP_PX
}

// 拍の位置を、いちばん近い grid 拍の倍数にそろえる（Clip を置く・動かすときの吸着に使う）
export function snapBeats(beats: number, grid: number): number {
  return grid > 0 ? Math.round(beats / grid) * grid : beats
}

// 拍の位置を「小節.拍」（どちらも1から）の表示にする。拍に端数があれば、拍の中のマスも「.マス」で足す
export function formatPosition(beats: number): string {
  const whole = Math.max(beats, 0)
  const bar = Math.floor(whole / BEATS_PER_BAR) + 1
  const beat = Math.floor(whole % BEATS_PER_BAR) + 1
  const step = Math.round((whole % 1) * STEPS_PER_BEAT)
  return step === 0 || step === STEPS_PER_BEAT ? `${bar}.${beat}` : `${bar}.${beat}.${step + 1}`
}

// ---- パターンの繰り返し

// patternBars 小節のパターンを totalBars 小節まで繰り返したときの、2回目以降に点くマスの位置
// （Timeline の左端からのマスの番号）。steps は1回分のマス（null は鳴らさない）
export function repeatedSteps(steps: readonly unknown[], patternBars: number, totalBars: number): number[] {
  const length = patternBars * STEPS_PER_BAR
  const total = totalBars * STEPS_PER_BAR
  if (length <= 0) return []
  const on = steps.flatMap((step, index) => (step === null || step === undefined ? [] : [index]))
  const positions: number[] = []
  for (let start = length; start < total; start += length) {
    for (const index of on) if (start + index < total) positions.push(start + index)
  }
  return positions
}

// ---- 目盛り（ルーラー）

export type RulerTick = {
  // Timeline の左端からの位置（px）
  x: number
  bar: number
  beat: number
  kind: 'bar' | 'beat'
  // 目盛りに出す文字。出さないなら空
  label: string
}

// totalBars 小節ぶんの目盛り。小節の頭は必ず線を出し、番号は混み合わない間隔で出す。
// 拍の目盛りは、1拍の幅に余裕があるときだけ出す
export function rulerTicks(totalBars: number, pxPerBeat: number): RulerTick[] {
  const barPx = barsToPx(1, pxPerBeat)
  const barLabelEvery = barLabelInterval(barPx)
  const showBeats = pxPerBeat >= BEAT_LINE_MIN_PX
  const beatLabels = pxPerBeat >= BEAT_LABEL_MIN_PX
  const ticks: RulerTick[] = []
  for (let bar = 1; bar <= totalBars; bar += 1) {
    const barStart = barsToPx(bar - 1, pxPerBeat)
    const labeled = (bar - 1) % barLabelEvery === 0
    ticks.push({ x: barStart, bar, beat: 1, kind: 'bar', label: labeled ? String(bar) : '' })
    if (!showBeats) continue
    for (let beat = 2; beat <= BEATS_PER_BAR; beat += 1) {
      ticks.push({
        x: barStart + beatsToPx(beat - 1, pxPerBeat),
        bar,
        beat,
        kind: 'beat',
        label: beatLabels ? `${bar}.${beat}` : '',
      })
    }
  }
  return ticks
}

// 小節の番号を何小節ごとに出すか（1・2・4・8…）
function barLabelInterval(barPx: number): number {
  let every = 1
  while (barPx * every < BAR_LABEL_MIN_PX) every *= 2
  return every
}

// ---- 拡大・縮小

export function clampZoom(pxPerBeat: number): number {
  return Math.min(Math.max(pxPerBeat, MIN_PX_PER_BEAT), MAX_PX_PER_BEAT)
}

// steps 段だけ拡大（正）・縮小（負）した、1拍の幅
export function zoomBy(pxPerBeat: number, steps: number): number {
  return clampZoom(pxPerBeat * ZOOM_FACTOR ** steps)
}

// 拡大・縮小しても、画面の anchorX（表示している範囲の左端からの px）の下にある時刻が動かないような、
// 新しい横スクロールの位置
export function zoomScrollLeft(scrollLeft: number, anchorX: number, fromPxPerBeat: number, toPxPerBeat: number): number {
  const beats = pxToBeats(scrollLeft + anchorX, fromPxPerBeat)
  return Math.max(beatsToPx(beats, toPxPerBeat) - anchorX, 0)
}

// 拡大の度合いを、既定の幅に対する % で表す（画面の表示用）
export function zoomPercent(pxPerBeat: number): number {
  return Math.round((pxPerBeat / DEFAULT_PX_PER_BEAT) * 100)
}
