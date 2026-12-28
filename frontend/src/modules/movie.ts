// Movie の画面（タイムラインで動画を組む）の、時間の計算と依頼の形。Vue も fetch も使わない。
// 時間はすべて秒。映像のトラックはクリップを隙間なく並べ、音声のトラックはクリップを好きな位置に置く

import type { MovieTransition, Video } from '../types/api.ts'
import type { Localized } from './i18n.ts'
import { VIDEO_KIND_LABELS, videoName } from './video.ts'

// バックエンドの schemas/movie.py と同じ上限
export const MAX_MOVIE_VIDEO_CLIPS = 50
export const MAX_MOVIE_AUDIO_CLIPS = 30
export const MAX_MOVIE_SECONDS = 600
export const MIN_CLIP_SECONDS = 0.1
export const MAX_AUDIO_REPEAT = 100
export const MAX_MOVIE_SUBTITLES = 100
export const MAX_SUBTITLE_LENGTH = 200
// 字幕を入れたときの長さ（秒）
export const DEFAULT_SUBTITLE_SECONDS = 2
// 画像を足したときの長さ（秒）
export const DEFAULT_IMAGE_SECONDS = 3
// ドラッグで動かす・切り詰めるときにそろえる刻み（秒）
export const SNAP_SECONDS = 0.1
// 拡大・縮小。100% のときに1秒を何 px で描くかと、倍率（%）の範囲
export const DEFAULT_PX_PER_SECOND = 48
export const MIN_ZOOM_PERCENT = 20
export const MAX_ZOOM_PERCENT = 500
// − / + で順に移る倍率（%）
export const ZOOM_STEPS = [20, 25, 33, 50, 67, 75, 100, 125, 150, 200, 300, 400, 500]
// タイムラインの後ろに足しておく余白（秒）と、少なくとも見せる長さ（秒）
export const TIMELINE_MARGIN_SECONDS = 10
export const MIN_TIMELINE_SECONDS = 30

export type MovieOrientation = 'horizontal' | 'vertical'

// できあがる動画の (幅, 高さ)。バックエンドの VideoOrientation と同じ
export const MOVIE_CANVAS: Record<MovieOrientation, { width: number; height: number }> = {
  horizontal: { width: 1920, height: 1080 },
  vertical: { width: 1080, height: 1920 },
}

// 字幕の既定の大きさと置き場所（できあがる動画のピクセル）。バックエンドの services/movie.py の CAPTIONS と同じ値。
// size は文字の大きさ、marginBottom は画面の下端からいちばん下の行の下端まで、paddingX は左右の余白。
// 行の高さは文字の大きさの1.3倍（バックエンドの layout.render_caption）。色と帯は CaptionStyle で決める
export const MOVIE_CAPTION: Record<MovieOrientation, { size: number; marginBottom: number; paddingX: number }> = {
  horizontal: { size: 60, marginBottom: 80, paddingX: 120 },
  vertical: { size: 56, marginBottom: 380, paddingX: 80 },
}

// 字幕の見た目。動画全体で1つ。size は文字の大きさ（できあがる動画のピクセル）で、null なら向きごとの既定（MOVIE_CAPTION）。
// color は文字の色、band は文字の後ろに敷く帯の色（どちらも #rrggbb）。band が null なら帯なし。バックエンドの CaptionStyle と同じ形
export type CaptionStyle = { size: number | null; color: string; band: string | null }
export const DEFAULT_CAPTION_STYLE: CaptionStyle = { size: null, color: '#ffffff', band: '#000000' }
// 帯を付け直したときの、はじめの色
export const DEFAULT_CAPTION_BAND = '#000000'
// 帯の濃さ（70%）。色を変えても同じにする。色の後ろに付ける2桁で、バックエンドの _CAPTION_BAND_ALPHA と同じ値
const CAPTION_BAND_ALPHA = 'b3'
// 字幕の文字の大きさの範囲。バックエンドの MIN_CAPTION_SIZE・MAX_CAPTION_SIZE と同じ値
export const MIN_CAPTION_SIZE = 20
export const MAX_CAPTION_SIZE = 120

// 画像・動画のどこを映すか。画面いっぱいに（余白なく）広げて zoom 倍にし、はみ出した分のうち
// 左・上から x・y 割のところを映す（0.5 で真ん中）。バックエンドの ImageFraming と同じ形
export type ImageFraming = { zoom: number; x: number; y: number }
// 拡大の上限。バックエンドの MAX_IMAGE_ZOOM と同じ値
export const MAX_IMAGE_ZOOM = 4
// 初めて動かしたときと、「画面いっぱいに広げる」を押したときの映し方（画面いっぱいに広げて真ん中）
export const DEFAULT_FRAMING: ImageFraming = { zoom: 1, x: 0.5, y: 0.5 }

// 映像のクリップのもと。作ってある動画か、素材の画像・動画。
// sourceSeconds は、もとの動画の長さ（秒）。画像は長さが無いので null
export type VideoSource =
  | { type: 'video'; videoId: string; url: string; title: string; sourceSeconds: number }
  | { type: 'asset'; assetId: string; url: string; title: string; kind: 'video'; sourceSeconds: number }
  | { type: 'asset'; assetId: string; url: string; title: string; kind: 'image'; sourceSeconds: null }

// 映像のトラックの1本。もとの start 秒目から seconds 秒だけ使う（画像は seconds 秒だけ出す）
// transition は、この1本の前のつなぎ目（前の1本からこの1本への切り替わり）の効果。1本目では使わない。
// transitionSeconds は、その切り替えの長さ（秒）。null なら効果ごとの既定の長さ（TRANSITION_DEFAULT_SECONDS）
// framing は画像・動画のどこを映すか。null なら、全体を縦横比を保って収め、余りを黒で埋める
export type VideoClip = {
  key: string
  source: VideoSource
  start: number
  seconds: number
  transition: MovieTransition
  transitionSeconds: number | null
  framing: ImageFraming | null
}

// 音声のトラックの1つ。できあがる動画の at 秒目から、音声の start 秒目を seconds 秒だけ鳴らす。
// 1回分（seconds）は、もとの音声の長さを超えられない。repeat 回だけ、その1回分を続けて繰り返す
export type AudioClip = {
  key: string
  assetId: string
  url: string
  title: string
  sourceSeconds: number
  at: number
  start: number
  seconds: number
  volume: number
  repeat: number
}

// 字幕を置く場所。文字のかたまりの真ん中を、画面の幅・高さの x・y 割のところに置く。バックエンドの CaptionPosition と同じ形
export type CaptionPosition = { x: number; y: number }

// 字幕のトラックに置く字幕。タイムラインの at 秒目から seconds 秒だけ text を出す。
// position が null なら、画面の下寄りの真ん中（MOVIE_CAPTION の marginBottom）に出す
export type SubtitleClip = {
  key: string
  text: string
  at: number
  seconds: number
  position: CaptionPosition | null
}

let counter = 0
export function newKey(prefix: string): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
}

// 秒を刻みにそろえる（小数の誤差を残さない）
export function snap(seconds: number, step = SNAP_SECONDS): number {
  return Math.round(Math.round(seconds / step) * step * 1000) / 1000
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high)
}

// もとを、映像のトラックに置くクリップにする。動画は全体を使い、画像は imageSeconds 秒だけ出す
export function videoClipOf(source: VideoSource, imageSeconds = DEFAULT_IMAGE_SECONDS): VideoClip {
  const seconds = source.sourceSeconds === null ? imageSecondsOf(imageSeconds) : Math.max(MIN_CLIP_SECONDS, source.sourceSeconds)
  return { key: newKey('video'), source, start: 0, seconds: snapDown(seconds), transition: 'none', transitionSeconds: null, framing: null }
}

// 動画のクリップの使うところを、もとの range の間にする
export function rangedClip(clip: VideoClip, range: { start: number; end: number }): VideoClip {
  return { ...clip, start: snap(range.start), seconds: snap(range.end - range.start) }
}

// 音声を、at 秒目に置くクリップにする。音声全体を使う
export function audioClipOf(asset: { assetId: string; url: string; title: string; sourceSeconds: number }, at: number): AudioClip {
  return { key: newKey('audio'), ...asset, at: snap(Math.max(0, at)), start: 0, seconds: snapDown(asset.sourceSeconds), volume: 1, repeat: 1 }
}

// 画像を出す長さ（秒）を、置ける範囲と刻みにそろえる。数でなければ既定の長さ
export function imageSecondsOf(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_IMAGE_SECONDS
  return snap(clamp(seconds, MIN_CLIP_SECONDS, MAX_MOVIE_SECONDS))
}

// 刻みに切り捨てる（もとの長さを超えないように）
function snapDown(seconds: number): number {
  return Math.max(MIN_CLIP_SECONDS, Math.floor(seconds / SNAP_SECONDS + 1e-6) * SNAP_SECONDS)
}

// ---- 映像のトラック

// 映像のトラックの長さ（＝できあがる動画の長さ）
export function videoTotal(clips: VideoClip[]): number {
  return clips.reduce((sum, clip) => sum + clip.seconds, 0)
}

// それぞれのクリップの始まりの位置（タイムラインの頭からの秒）
export function videoStarts(clips: VideoClip[]): number[] {
  const starts: number[] = []
  let at = 0
  for (const clip of clips) {
    starts.push(at)
    at += clip.seconds
  }
  return starts
}

// 映像のトラックの at 秒目にあるクリップの番号と、そのクリップの中の秒。どれにもかからなければ null
export function videoAt(clips: VideoClip[], at: number): { index: number; offset: number } | null {
  let start = 0
  for (const [index, clip] of clips.entries()) {
    if (at >= start && at < start + clip.seconds) return { index, offset: at - start }
    start += clip.seconds
  }
  return null
}

// クリップの左端を delta 秒だけ動かす（使い始めの位置を変える）。右端（使い終わりの位置）は動かさない。
// 動画は、もとの頭より前には伸ばせない。画像は長さだけが変わる
export function trimVideoStart(clip: VideoClip, delta: number): VideoClip {
  const end = clip.start + clip.seconds
  if (clip.source.sourceSeconds === null) {
    const seconds = snap(clamp(clip.seconds - delta, MIN_CLIP_SECONDS, MAX_MOVIE_SECONDS))
    return { ...clip, seconds }
  }
  const start = snap(clamp(clip.start + delta, 0, end - MIN_CLIP_SECONDS))
  return { ...clip, start, seconds: snap(end - start) }
}

// クリップの右端を delta 秒だけ動かす（長さを変える）。動画は、もとの終わりより後ろには伸ばせない
export function trimVideoEnd(clip: VideoClip, delta: number): VideoClip {
  const limit = clip.source.sourceSeconds === null ? MAX_MOVIE_SECONDS : clip.source.sourceSeconds - clip.start
  // 刻みにそろえても、もとの終わりを超えないよう、上限は切り捨てる
  return { ...clip, seconds: Math.min(snap(clamp(clip.seconds + delta, MIN_CLIP_SECONDS, limit)), snapDown(limit)) }
}

// 映像のトラックの並びで、at 秒目にいちばん近いクリップの境目の番号（0〜本数）。ドラッグで並べ替えるときの入れ先
export function nearestSlot(clips: VideoClip[], at: number): number {
  let best = 0
  let bestDistance = Math.abs(at)
  let edge = 0
  for (const [index, clip] of clips.entries()) {
    edge += clip.seconds
    const distance = Math.abs(at - edge)
    if (distance < bestDistance) {
      best = index + 1
      bestDistance = distance
    }
  }
  return best
}

// 並びの from 番目を、境目 slot（slot 番目の前。0〜本数）へ動かした新しい並び
export function moveToSlot<T>(items: T[], from: number, slot: number): T[] {
  if (from < 0 || from >= items.length) return items
  // 取り出すと、それより後ろの境目は1つ前にずれる
  const to = slot > from ? slot - 1 : slot
  if (to === from) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item as T)
  return next
}

// クリップを分ける。at はクリップの中の秒（頭から）。分けられない位置なら null
export function splitVideoClip(clip: VideoClip, at: number): [VideoClip, VideoClip] | null {
  const offset = snap(at)
  if (offset < MIN_CLIP_SECONDS || clip.seconds - offset < MIN_CLIP_SECONDS) return null
  const first = { ...clip, seconds: offset }
  const second = {
    ...clip,
    key: newKey('video'),
    // 分けたところは、もとは続いていた映像なので効果をかけない
    transition: 'none' as const,
    transitionSeconds: null,
    start: clip.source.sourceSeconds === null ? clip.start : snap(clip.start + offset),
    seconds: snap(clip.seconds - offset),
  }
  return [first, second]
}

// ---- 音声のトラック

// 音声のクリップがタイムラインで占める長さ（1回分×繰り返す回数）
export function audioLength(clip: AudioClip): number {
  return clip.seconds * clip.repeat
}

// 音声のクリップの終わりの位置（タイムラインの頭からの秒）
export function audioEnd(clip: AudioClip): number {
  return clip.at + audioLength(clip)
}

// 音声のクリップを at 秒目に動かす
export function moveAudio(clip: AudioClip, at: number): AudioClip {
  return { ...clip, at: snap(clamp(at, 0, Math.max(0, MAX_MOVIE_SECONDS - audioLength(clip)))) }
}

// 繰り返す回数を変える（1〜MAX_AUDIO_REPEAT）
export function repeatAudio(clip: AudioClip, repeat: number): AudioClip {
  return { ...clip, repeat: Math.round(clamp(repeat, 1, MAX_AUDIO_REPEAT)) }
}

// タイムラインの at 秒目に、音声のクリップが鳴らすもとの位置（秒）。鳴らしていなければ null
export function audioSourceAt(clip: AudioClip, at: number): number | null {
  if (at < clip.at || at >= audioEnd(clip)) return null
  return clip.start + ((at - clip.at) % clip.seconds)
}

// 音声のクリップの左端を delta 秒だけ動かす。右端（鳴り終わりの位置）は動かさない
export function trimAudioStart(clip: AudioClip, delta: number): AudioClip {
  const shift = clamp(delta, -Math.min(clip.start, clip.at), clip.seconds - MIN_CLIP_SECONDS)
  return { ...clip, at: snap(clip.at + shift), start: snap(clip.start + shift), seconds: snap(clip.seconds - shift) }
}

// 音声のクリップの右端を delta 秒だけ動かす（1回分の長さを変える）。1回分は、音声の終わりより後ろには伸ばせない。
// 繰り返しているときは、右端がドラッグに付いてくるよう、1回分は delta を回数で割った分だけ変える
export function trimAudioEnd(clip: AudioClip, delta: number): AudioClip {
  const limit = clip.sourceSeconds - clip.start
  const seconds = clip.seconds + delta / clip.repeat
  return { ...clip, seconds: Math.min(snap(clamp(seconds, MIN_CLIP_SECONDS, limit)), snapDown(limit)) }
}

// 音声のクリップを、重ならないように段に分ける。並びと同じ順で、それぞれの段の番号（0から）を返す
export function audioLanes(clips: AudioClip[]): number[] {
  const order = clips.map((clip, index) => ({ clip, index })).sort((a, b) => a.clip.at - b.clip.at)
  const laneEnds: number[] = []
  const lanes = new Array<number>(clips.length).fill(0)
  for (const { clip, index } of order) {
    let lane = laneEnds.findIndex((end) => end <= clip.at + 1e-6)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(0)
    }
    laneEnds[lane] = audioEnd(clip)
    lanes[index] = lane
  }
  return lanes
}

// ---- 字幕のトラック

// 字幕の終わりの位置（タイムラインの頭からの秒）
export function subtitleEnd(clip: SubtitleClip): number {
  return clip.at + clip.seconds
}

// at 秒目に入れる、空の字幕。at がほかの字幕の中なら、その字幕の後ろに置く。
// 長さは既定の長さにし、後ろの字幕にぶつかるなら、その手前までに縮める（縮めると短すぎるなら既定の長さのまま）。
// 置く場所は、すぐ前の字幕と同じにする（続けて入れる字幕が同じところに出るように）
export function newSubtitleAt(subtitles: SubtitleClip[], at: number): SubtitleClip {
  let start = snap(Math.max(0, at))
  const covering = subtitles.find((clip) => clip.at <= start + 1e-6 && start < subtitleEnd(clip) - 1e-6)
  if (covering) start = subtitleEnd(covering)
  const next = Math.min(...subtitles.filter((clip) => clip.at >= start - 1e-6).map((clip) => clip.at), Infinity)
  const room = snap(next - start)
  const seconds = room >= MIN_CLIP_SECONDS && room < DEFAULT_SUBTITLE_SECONDS ? room : DEFAULT_SUBTITLE_SECONDS
  const previous = subtitles.filter((clip) => clip.at < start).sort((a, b) => b.at - a.at)[0]
  return {
    key: newKey('subtitle'),
    text: '',
    at: snap(clamp(start, 0, MAX_MOVIE_SECONDS - seconds)),
    seconds,
    position: previous?.position ?? null,
  }
}

// 字幕の真ん中を置く場所を、文字のかたまりが画面からはみ出さないよう内側に寄せる。
// half は、かたまりの幅・高さの半分（画面の幅・高さに対する割合）。左右の真ん中の近くなら、真ん中に吸い付ける
const CAPTION_CENTER_MAGNET = 0.02
export function clampCaptionPosition(position: CaptionPosition, half: { x: number; y: number }): CaptionPosition {
  const x = Math.abs(position.x - 0.5) < CAPTION_CENTER_MAGNET ? 0.5 : position.x
  const round = (value: number) => Math.round(value * 1000) / 1000
  return {
    x: round(clamp(x, Math.min(half.x, 0.5), Math.max(1 - half.x, 0.5))),
    y: round(clamp(position.y, Math.min(half.y, 0.5), Math.max(1 - half.y, 0.5))),
  }
}

// 字幕の文字の大きさ。決めていなければ、向きごとの既定
export function captionSize(style: CaptionStyle, orientation: MovieOrientation): number {
  return style.size ?? MOVIE_CAPTION[orientation].size
}

// 入れた文字の大きさを、範囲の中の整数にする。数でなければ null（向きごとの既定）
export function captionSizeOf(value: number): number | null {
  return Number.isFinite(value) ? Math.round(clamp(value, MIN_CAPTION_SIZE, MAX_CAPTION_SIZE)) : null
}

// 帯の色に、決まった濃さを付けた CSS の色。帯なしなら null
export function captionBandColor(style: CaptionStyle): string | null {
  return style.band === null ? null : style.band + CAPTION_BAND_ALPHA
}

// 字幕の見た目が既定のままか
export function isDefaultCaptionStyle(style: CaptionStyle): boolean {
  return (
    style.size === DEFAULT_CAPTION_STYLE.size && style.color === DEFAULT_CAPTION_STYLE.color && style.band === DEFAULT_CAPTION_STYLE.band
  )
}

// 字幕を at 秒目に動かす
export function moveSubtitle(clip: SubtitleClip, at: number): SubtitleClip {
  return { ...clip, at: snap(clamp(at, 0, Math.max(0, MAX_MOVIE_SECONDS - clip.seconds))) }
}

// 字幕の左端を delta 秒だけ動かす。右端（出し終わりの位置）は動かさない
export function trimSubtitleStart(clip: SubtitleClip, delta: number): SubtitleClip {
  const shift = clamp(delta, -clip.at, clip.seconds - MIN_CLIP_SECONDS)
  return { ...clip, at: snap(clip.at + shift), seconds: snap(clip.seconds - shift) }
}

// 字幕の右端を delta 秒だけ動かす
export function trimSubtitleEnd(clip: SubtitleClip, delta: number): SubtitleClip {
  return { ...clip, seconds: snap(clamp(clip.seconds + delta, MIN_CLIP_SECONDS, MAX_MOVIE_SECONDS - clip.at)) }
}

// at 秒目に出す字幕。無ければ null（重なっていれば、後ろから始まるほう）
export function subtitleAt(subtitles: SubtitleClip[], at: number): SubtitleClip | null {
  let found: SubtitleClip | null = null
  for (const clip of subtitles) {
    if (clip.at <= at && at < subtitleEnd(clip) && (!found || clip.at > found.at)) found = clip
  }
  return found
}

// ほかの字幕と時間が重なっている字幕の key（同じ場所に出すので、重なると読めない）
export function overlappingSubtitleKeys(subtitles: SubtitleClip[]): Set<string> {
  const ordered = [...subtitles].sort((a, b) => a.at - b.at)
  const keys = new Set<string>()
  ordered.forEach((clip, index) => {
    const next = ordered[index + 1]
    if (next && next.at < subtitleEnd(clip) - 1e-6) {
      keys.add(clip.key)
      keys.add(next.key)
    }
  })
  return keys
}

// ---- 時間の目盛り

// 目盛りの段。major はラベル付きの秒、second は秒、half は 0.5 秒、tenth は 0.1 秒
export type TickLevel = 'major' | 'second' | 'half' | 'tenth'
export type SecondTick = { seconds: number; label: string; level: TickLevel }

// 目盛りどうしをこれより詰めては描かない（px）
const MIN_TICK_GAP_PX = 10
const MIN_HALF_GAP_PX = 8
const MIN_TENTH_GAP_PX = 4

// 0〜total 秒の目盛り。1目盛りを1秒にして、幅があれば 0.5 秒と 0.1 秒の細かい目盛りを足す。
// 1秒の幅に合わせて、ラベルを付ける間隔を決める（縮めて1秒が狭すぎるときは、秒の目盛りを間引く）
export function secondTicks(total: number, pxPerSecond: number): SecondTick[] {
  const steps = [1, 2, 5, 10, 15, 30, 60]
  const labelEvery = steps.find((step) => step * pxPerSecond >= 56) ?? 120
  const tickEvery = steps.find((step) => step * pxPerSecond >= MIN_TICK_GAP_PX) ?? labelEvery
  // 0.1 秒の目盛りを何本ごとに描くか（1 なら 0.1 秒ごと、5 なら 0.5 秒ごと、0 なら描かない）
  const tenthEvery = pxPerSecond / 10 >= MIN_TENTH_GAP_PX ? 1 : pxPerSecond / 2 >= MIN_HALF_GAP_PX ? 5 : 0
  const ticks: SecondTick[] = []
  const tenths = Math.floor(total * 10 + 1e-6)
  for (let tenth = 0; tenth <= tenths; tenth += 1) {
    const seconds = tenth / 10
    let level: TickLevel | null = null
    if (tenth % 10 === 0) {
      const whole = tenth / 10
      if (whole % labelEvery === 0) level = 'major'
      else if (whole % tickEvery === 0) level = 'second'
    } else if (tenthEvery > 0 && tenth % tenthEvery === 0) {
      level = tenth % 5 === 0 ? 'half' : 'tenth'
    }
    if (level) ticks.push({ seconds, label: level === 'major' ? formatClock(seconds) : '', level })
  }
  return ticks
}

// 秒を「1:05」や「0:03.5」の形にする（小数は1桁まで）
export function formatClock(seconds: number, decimals = false): string {
  const whole = Math.max(0, seconds)
  const minutes = Math.floor(whole / 60)
  const rest = whole - minutes * 60
  const text = decimals ? rest.toFixed(1).padStart(4, '0') : String(Math.floor(rest)).padStart(2, '0')
  return `${minutes}:${text}`
}

// 中身の終わりの位置（秒）。映像・音声・字幕のいちばん後ろ。何も無ければ 0
export function timelineEnd(videoClips: VideoClip[], audioClips: AudioClip[], subtitles: SubtitleClip[] = []): number {
  return Math.max(videoTotal(videoClips), ...audioClips.map(audioEnd), ...subtitles.map(subtitleEnd), 0)
}

// タイムラインに出す長さ（秒）。中身の後ろに余白を足す
export function timelineSeconds(videoClips: VideoClip[], audioClips: AudioClip[], subtitles: SubtitleClip[] = []): number {
  return Math.max(MIN_TIMELINE_SECONDS, Math.ceil(timelineEnd(videoClips, audioClips, subtitles) + TIMELINE_MARGIN_SECONDS))
}

// 見せたいところの前後に空けておく幅（px）
const VIEW_MARGIN_PX = 16

// start〜end（どれも Timeline の頭からの px）のクリップを見せるための、横のスクロールの位置（px）。
// scroll は今の位置、view は見えている幅。クリップ全体か、見えている幅の半分以上が見えていれば、動かさないので null。
// 幅に収まらないクリップは、頭を見せる
export function scrollToShow(scroll: number, view: number, start: number, end: number): number | null {
  const visible = Math.min(end, scroll + view) - Math.max(start, scroll)
  if (visible >= Math.min(end - start, view / 2) - 0.5) return null
  const fits = end - start + VIEW_MARGIN_PX * 2 <= view
  return Math.max(0, fits && start > scroll ? end + VIEW_MARGIN_PX - view : start - VIEW_MARGIN_PX)
}

// ---- 依頼

export type MovieRequestBody = {
  title: string
  orientation: MovieOrientation
  original_volume: number
  video_clips: {
    video_id?: string
    asset_id?: string
    start_seconds: number
    seconds: number
    transition: MovieTransition
    transition_seconds?: number
    framing?: ImageFraming
  }[]
  audio_clips: { asset_id: string; at_seconds: number; start_seconds: number; seconds: number; volume: number; repeat: number }[]
  subtitles: { text: string; at_seconds: number; seconds: number; position?: CaptionPosition }[]
  caption_style: CaptionStyle
}

// 画面の状態を、POST /api/movies の依頼の形にする
export function movieRequestBody(
  title: string,
  orientation: MovieOrientation,
  originalVolume: number,
  videoClips: VideoClip[],
  audioClips: AudioClip[],
  subtitles: SubtitleClip[] = [],
  captionStyle: CaptionStyle = DEFAULT_CAPTION_STYLE,
): MovieRequestBody {
  return {
    title,
    orientation,
    original_volume: originalVolume,
    video_clips: videoClips.map((clip, index) => ({
      ...(clip.source.type === 'video' ? { video_id: clip.source.videoId } : { asset_id: clip.source.assetId }),
      start_seconds: clip.start,
      seconds: clip.seconds,
      // 1本目の前につなぎ目は無い
      transition: index === 0 ? 'none' : clip.transition,
      // 長さは選んだときだけ送る（送らなければ、効果ごとの既定の長さ）
      ...(index > 0 && clip.transition !== 'none' && clip.transitionSeconds !== null
        ? { transition_seconds: clip.transitionSeconds }
        : {}),
      // 映す範囲は決めたときだけ送る（送らなければ、全体を収める）
      ...(clip.framing ? { framing: clip.framing } : {}),
    })),
    // 全体より後ろから鳴らし始める音声は鳴らないので送らない
    audio_clips: audioClips
      .filter((clip) => clip.at < videoTotal(videoClips))
      .map((clip) => ({
        asset_id: clip.assetId,
        at_seconds: clip.at,
        start_seconds: clip.start,
        seconds: clip.seconds,
        volume: clip.volume,
        repeat: clip.repeat,
      })),
    // 文字の無い字幕と、全体より後ろから出す字幕は出ないので送らない
    subtitles: subtitles
      .filter((clip) => clip.text.trim() !== '' && clip.at < videoTotal(videoClips))
      .map((clip) => ({
        text: clip.text,
        at_seconds: clip.at,
        seconds: clip.seconds,
        ...(clip.position ? { position: clip.position } : {}),
      })),
    caption_style: captionStyle,
  }
}

// 依頼できない理由。問題が無ければ null
export function movieProblem(videoClips: VideoClip[], audioClips: AudioClip[], subtitles: SubtitleClip[] = []): Localized | null {
  if (videoClips.length === 0) {
    return { en: 'Add at least one video or image to the video track.', ja: '映像のトラックに、動画か画像を1つ以上置いてください。' }
  }
  if (videoTotal(videoClips) > MAX_MOVIE_SECONDS + 1e-6) {
    return { en: `The movie can be up to ${MAX_MOVIE_SECONDS / 60} minutes long.`, ja: `動画の長さは${MAX_MOVIE_SECONDS / 60}分までです。` }
  }
  if (videoClips.length > MAX_MOVIE_VIDEO_CLIPS) {
    return { en: `Up to ${MAX_MOVIE_VIDEO_CLIPS} clips on the video track.`, ja: `映像のトラックに置けるのは${MAX_MOVIE_VIDEO_CLIPS}個までです。` }
  }
  if (audioClips.length > MAX_MOVIE_AUDIO_CLIPS) {
    return { en: `Up to ${MAX_MOVIE_AUDIO_CLIPS} clips on the audio track.`, ja: `音声のトラックに置けるのは${MAX_MOVIE_AUDIO_CLIPS}個までです。` }
  }
  if (subtitles.length > MAX_MOVIE_SUBTITLES) {
    return { en: `Up to ${MAX_MOVIE_SUBTITLES} subtitles.`, ja: `字幕は${MAX_MOVIE_SUBTITLES}個までです。` }
  }
  if (overlappingSubtitleKeys(subtitles).size > 0) {
    return {
      en: 'Some subtitles overlap in time (shown in red). Move them apart.',
      ja: '時間の重なっている字幕があります（赤い枠）。重ならないように動かしてください。',
    }
  }
  return null
}

// 倍率（%）を範囲に収め、整数にする。数でなければ 100%
export function clampZoomPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 100
  return Math.round(clamp(percent, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT))
}

// 今の倍率から、− / + で移る次の倍率。direction は 1 で拡大、-1 で縮小。
// 途中の値（手で入れた 110% など）からは、その向きでいちばん近い段に移る
export function nextZoomPercent(percent: number, direction: 1 | -1): number {
  const next = direction > 0 ? ZOOM_STEPS.find((step) => step > percent) : ZOOM_STEPS.findLast((step) => step < percent)
  return next ?? (direction > 0 ? MAX_ZOOM_PERCENT : MIN_ZOOM_PERCENT)
}

// 頭から end 秒目までが、幅 view（px）に収まるいちばん大きい倍率（%）。範囲の外なら端に収める。中身が無ければ 100%
export function fitZoomPercent(end: number, view: number): number {
  if (end <= 0) return 100
  return clampZoomPercent(Math.floor(((view - VIEW_MARGIN_PX) / (end * DEFAULT_PX_PER_SECOND)) * 100))
}

// 倍率（%）から、1秒を何 px で描くか
export function pxPerSecondAt(percent: number): number {
  return (DEFAULT_PX_PER_SECOND * percent) / 100
}

// ---- つなぎ目

// つなぎ目を選んでいるときの selectedKey。つなぎ目は、その後ろのクリップのキーで表す
const JOIN_PREFIX = 'join:'

export function joinKey(clipKey: string): string {
  return JOIN_PREFIX + clipKey
}

// selectedKey がつなぎ目なら、その後ろのクリップのキー。つなぎ目でなければ null
export function joinClipKey(key: string | null): string | null {
  return key?.startsWith(JOIN_PREFIX) ? key.slice(JOIN_PREFIX.length) : null
}

// at 秒がつなぎ目の上（前後 tolerance 秒以内）なら、そのつなぎ目の後ろのクリップ。つなぎ目の上でなければ null。
// 1本目の頭はつなぎ目ではない
export function joinAt(clips: VideoClip[], at: number, tolerance = 0.05): VideoClip | null {
  const starts = videoStarts(clips)
  const index = starts.findIndex((start, i) => i > 0 && Math.abs(start - at) <= tolerance)
  return index > 0 ? (clips[index] ?? null) : null
}

// at 秒で映像のクリップを2つに分けられるか（クリップの頭・終わりに近すぎず、刻みにそろえても短すぎない）
export function canSplitAt(clips: VideoClip[], at: number): boolean {
  const found = videoAt(clips, at)
  const clip = found ? clips[found.index] : undefined
  return clip !== undefined && found !== null && splitVideoClip(clip, found.offset) !== null
}

// ---- つなぎ目の効果

// つなぎ目の効果の選択肢。系統ごとにまとめて並べる
export const TRANSITION_GROUPS: { label: Localized; options: { value: MovieTransition; label: Localized }[] }[] = [
  { label: { en: 'None', ja: 'なし' }, options: [{ value: 'none', label: { en: 'Cut (no effect)', ja: 'カット（効果なし）' } }] },
  {
    label: { en: 'Fade', ja: 'フェード' },
    options: [
      { value: 'fade', label: { en: 'Crossfade', ja: 'クロスフェード' } },
      { value: 'fade_black', label: { en: 'Fade through black', ja: '黒を挟んでフェード' } },
      { value: 'fade_white', label: { en: 'Fade through white', ja: '白を挟んでフェード' } },
    ],
  },
  {
    label: { en: 'Slide', ja: 'スライド' },
    options: [
      { value: 'slide_left', label: { en: 'Slide (right to left)', ja: 'スライド（右から左へ）' } },
      { value: 'slide_right', label: { en: 'Slide (left to right)', ja: 'スライド（左から右へ）' } },
      { value: 'slide_up', label: { en: 'Slide (bottom to top)', ja: 'スライド（下から上へ）' } },
      { value: 'slide_down', label: { en: 'Slide (top to bottom)', ja: 'スライド（上から下へ）' } },
    ],
  },
  {
    label: { en: 'Dynamic', ja: '動きのある効果' },
    options: [
      { value: 'whip_pan', label: { en: 'Whip pan', ja: 'ホイップパン' } },
      { value: 'glitch', label: { en: 'Glitch', ja: 'グリッチ' } },
    ],
  },
]

// 効果ごとの既定の切り替えの長さ（秒）。バックエンドの services/movie.py の _default_transition() と同じ
export const TRANSITION_DEFAULT_SECONDS: Record<MovieTransition, number> = {
  none: 0,
  fade: 0.5,
  fade_black: 0.6,
  fade_white: 0.6,
  slide_left: 0.4,
  slide_right: 0.4,
  slide_up: 0.4,
  slide_down: 0.4,
  whip_pan: 0.3,
  glitch: 0.3,
}

// 選べる切り替えの長さ（秒）。null は効果ごとの既定の長さ。上限はバックエンドの MAX_TRANSITION_SECONDS と同じ5秒
export const TRANSITION_LENGTHS: (number | null)[] = [null, 0.5, 1, 1.5, 2, 3, 5]

// 切り替えの長さの選択肢の表示名。効果が決まっていなければ（null）、標準の秒数は出さない
export function transitionLengthLabel(seconds: number | null, transition: MovieTransition | null): Localized {
  if (seconds === null) {
    if (transition === null || transition === 'none') return { en: 'Standard', ja: '標準' }
    const standard = TRANSITION_DEFAULT_SECONDS[transition]
    return { en: `Standard (${standard}s)`, ja: `標準（${standard}秒）` }
  }
  return { en: `${seconds}s`, ja: `${seconds}秒` }
}

// next の前のつなぎ目で、実際に重ねる長さ（秒）。前後の映像の短いほうの半分までに縮める（バックエンドの media.py と同じ）。
// カットなら 0
export function joinSeconds(previous: VideoClip, next: VideoClip): number {
  if (next.transition === 'none') return 0
  const wanted = next.transitionSeconds ?? TRANSITION_DEFAULT_SECONDS[next.transition]
  return Math.round(Math.min(wanted, previous.seconds / 2, next.seconds / 2) * 100) / 100
}

// next の前のつなぎ目で選んだ長さより、実際に重ねる長さが短くなるか
export function joinShortened(previous: VideoClip, next: VideoClip): boolean {
  if (next.transition === 'none') return false
  const wanted = next.transitionSeconds ?? TRANSITION_DEFAULT_SECONDS[next.transition]
  return joinSeconds(previous, next) < wanted - 1e-6
}

// つなぎ目の効果の表示名
export function transitionLabel(transition: MovieTransition): Localized {
  for (const group of TRANSITION_GROUPS) {
    const option = group.options.find((o) => o.value === transition)
    if (option) return option.label
  }
  return { en: transition, ja: transition }
}

// ---- 足す候補

// 映像のトラックに足せる、できあがった動画。一覧に出す名前と種類を添える
export type MovieCandidate = { title: string; label: Localized; video: Video }

export function movieCandidateOf(video: Video): MovieCandidate {
  return { title: videoName(video), label: VIDEO_KIND_LABELS[video.kind], video }
}

// 作った動画の一覧から、足せる動画を取り出す。
// YouTube から取り込んだだけの素材や、ナレーションの音声は、作った動画の一覧に無い（素材の一覧から足す）
export function movieCandidates(videos: Video[]): MovieCandidate[] {
  return videos.map(movieCandidateOf)
}

// ---- 画像・動画の映す範囲

// framing で画像・動画を置くときの、広げた大きさと、そこから切り抜く左上の位置（どれも画面の px）。
// image（もとの大きさ）を、画面（canvas）を余白なく覆う大きさにし、さらに zoom 倍にする。はみ出した幅・高さのうち、
// framing.x・y 割のところから画面の大きさだけ切り抜く。バックエンドの media.framed_image_box と同じ計算（変えるときは両方を直す）
export function framedImageBox(
  image: { width: number; height: number },
  canvas: { width: number; height: number },
  framing: ImageFraming,
): { width: number; height: number; left: number; top: number } {
  const scale = Math.max(canvas.width / image.width, canvas.height / image.height) * framing.zoom
  // 丸めで画面より小さくならないようにする
  const width = Math.max(canvas.width, Math.round(image.width * scale))
  const height = Math.max(canvas.height, Math.round(image.height * scale))
  return {
    width,
    height,
    left: Math.round(framing.x * (width - canvas.width)),
    top: Math.round(framing.y * (height - canvas.height)),
  }
}

// 画像・動画を掴んで動かしたあとの framing。dx・dy は、動かした量をプレビューの幅・高さに対する割合で表したもの
// （右・下へ動かすと、絵が右・下へずれて、左・上の部分が見えてくる）
export function dragFraming(
  framing: ImageFraming,
  image: { width: number; height: number },
  canvas: { width: number; height: number },
  dx: number,
  dy: number,
): ImageFraming {
  const box = framedImageBox(image, canvas, framing)
  const overflowX = box.width - canvas.width
  const overflowY = box.height - canvas.height
  return {
    zoom: framing.zoom,
    x: overflowX > 0 ? clamp(framing.x - (dx * canvas.width) / overflowX, 0, 1) : framing.x,
    y: overflowY > 0 ? clamp(framing.y - (dy * canvas.height) / overflowY, 0, 1) : framing.y,
  }
}

// 拡大率を変えた framing（1〜MAX_IMAGE_ZOOM 倍に収める）
export function zoomFraming(framing: ImageFraming, zoom: number): ImageFraming {
  return { ...framing, zoom: Math.round(clamp(zoom, 1, MAX_IMAGE_ZOOM) * 100) / 100 }
}
