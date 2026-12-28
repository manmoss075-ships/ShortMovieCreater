// Movie の編集の状態。元に戻す・やり直すで控えておき、ブラウザーに保存して、戻すもの。Vue も fetch も使わない

import type { TextStyle } from '../types/api.ts'
import {
  type AudioClip,
  type CaptionPosition,
  type CaptionStyle,
  clamp,
  DEFAULT_CAPTION_STYLE,
  type FixedText,
  FIXED_TEXT_ROLES,
  type ImageFraming,
  MAX_AUDIO_REPEAT,
  MAX_BOTTOM_TEXT_LENGTH,
  MAX_CAPTION_SIZE,
  MAX_HEADING_LENGTH,
  MAX_IMAGE_ZOOM,
  MAX_MOVIE_SECONDS,
  MAX_SUBTITLE_LENGTH,
  MAX_SUBTITLE_TRACK_NAME,
  MAX_SUBTITLE_TRACKS,
  MIN_CAPTION_SIZE,
  MIN_CLIP_SECONDS,
  MOVIE_CANVAS,
  type MovieOrientation,
  newKey,
  SNAP_SECONDS,
  type Spoken,
  type SubtitleClip,
  type SubtitleTrack,
  TRANSITION_DEFAULT_SECONDS,
  type VideoClip,
  type VideoSource,
} from './movie.ts'
import { isFileId, isFileOf, isRecord, parseList, parseTextStyle, type Saved, textOf, within } from './savedDraft.ts'

// 選択・再生位置・倍率などの、画面の見え方だけのものは含めない。
// 項目を足すときは、ここと、下の parseMovieEdit() と、useMovieEditor の readEdit()・writeEdit() に足す
export type MovieEdit = {
  title: string
  orientation: MovieOrientation
  originalVolume: number
  videoClips: VideoClip[]
  audioClips: AudioClip[]
  subtitles: SubtitleClip[]
  // 字幕の段（上から順に）。必ず1つ以上ある
  subtitleTracks: SubtitleTrack[]
  fixedTexts: FixedText[]
}

// 中身が同じか。クリップの並びは変えるたびに作り直すので、同じ参照なら中身は比べない
export function sameMovieEdit(a: MovieEdit, b: MovieEdit): boolean {
  return (Object.keys(a) as (keyof MovieEdit)[]).every((key) => a[key] === b[key] || JSON.stringify(a[key]) === JSON.stringify(b[key]))
}

// 続きを編集するものがあるか（クリップか字幕か、ずっと出す文字が1つでもあるか）
export function hasClips(edit: MovieEdit): boolean {
  return edit.videoClips.length + edit.audioClips.length + edit.subtitles.length + edit.fixedTexts.length > 0
}

// ---- ブラウザーに保存する形

// 形を変えて前のものを読めなくなったら増やす。項目を足すだけなら、無いときの既定を parseMovieEdit() で決めて、増やさない
const VERSION = 1

// 保存する文字列にする
export function serializeMovieEdit(edit: MovieEdit): string {
  return JSON.stringify({ version: VERSION, edit })
}

// 保存した文字列を編集の状態に戻す。形や範囲のおかしいクリップは捨て、ほかの項目は既定にする。
// 全体が読めない（壊れている、版が違う）なら null。クリップの key は、今から作るものと重ならないよう付け直す
export function parseMovieEdit(text: string): MovieEdit | null {
  let saved: unknown
  try {
    saved = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(saved) || saved.version !== VERSION || !isRecord(saved.edit)) return null
  const edit = saved.edit
  const subtitleTracks = parseSubtitleTracks(edit)
  return {
    title: typeof edit.title === 'string' ? edit.title.slice(0, MAX_TITLE_LENGTH) : '',
    orientation: isOrientation(edit.orientation) ? edit.orientation : 'horizontal',
    originalVolume: within(edit.originalVolume, 0, 1) ? edit.originalVolume : 1,
    videoClips: parseList(edit.videoClips, parseVideoClip),
    audioClips: parseList(edit.audioClips, parseAudioClip),
    subtitles: parseList(edit.subtitles, (value) => parseSubtitle(value, subtitleTracks)),
    subtitleTracks,
    fixedTexts: parseFixedTexts(edit.fixedTexts),
  }
}

// バックエンドの MovieRequest の title と同じ上限
const MAX_TITLE_LENGTH = 200
// もとの動画・音声の長さと、置く位置の上限（秒）。大きすぎる値で Timeline の目盛りを描けなくならないように
const MAX_SAVED_SECONDS = 6 * 60 * 60
// 使う範囲は刻みに丸めてあるので、もとの終わりをこれだけは超えてよい（秒）
const ROUNDING_SECONDS = SNAP_SECONDS + 1e-6
const MIN_TRANSITION_SECONDS = 0.1
const MAX_TRANSITION_SECONDS = 5

function isOrientation(value: unknown): value is MovieOrientation {
  return typeof value === 'string' && Object.hasOwn(MOVIE_CANVAS, value)
}

function isTransition(value: unknown): value is VideoClip['transition'] {
  return typeof value === 'string' && Object.hasOwn(TRANSITION_DEFAULT_SECONDS, value)
}

// もとの start 秒目から seconds 秒の範囲が、もとの長さに収まっているか
function fitsSource(start: unknown, seconds: unknown, sourceSeconds: number): boolean {
  return (
    within(start, 0, sourceSeconds) &&
    within(seconds, MIN_CLIP_SECONDS - 1e-6, MAX_SAVED_SECONDS) &&
    start + seconds <= sourceSeconds + ROUNDING_SECONDS
  )
}

function parseSource(value: unknown): VideoSource | null {
  if (!isRecord(value) || typeof value.title !== 'string') return null
  const { type, kind, sourceSeconds } = value
  const base = { url: value.url as string, title: value.title }
  if (type === 'video') {
    if (!isFileOf('videos', value.videoId, value.url) || !within(sourceSeconds, 0, MAX_SAVED_SECONDS)) return null
    return { type, videoId: value.videoId as string, ...base, sourceSeconds }
  }
  if (type !== 'asset' || !isFileOf('assets', value.assetId, value.url)) return null
  const assetId = value.assetId as string
  if (kind === 'image') return sourceSeconds === null ? { type, assetId, ...base, kind, sourceSeconds } : null
  if (kind === 'video') return within(sourceSeconds, 0, MAX_SAVED_SECONDS) ? { type, assetId, ...base, kind, sourceSeconds } : null
  return null
}

function parseVideoClip(value: Saved): VideoClip | null {
  const source = parseSource(value.source)
  if (!source) return null
  const { start, seconds } = value
  // 画像にもとの長さは無いので、置ける長さの範囲だけを見る
  const fits =
    source.sourceSeconds === null
      ? within(start, 0, MAX_SAVED_SECONDS) && within(seconds, MIN_CLIP_SECONDS - 1e-6, MAX_MOVIE_SECONDS)
      : fitsSource(start, seconds, source.sourceSeconds)
  if (!fits) return null
  return {
    key: newKey('video'),
    source,
    start: start as number,
    seconds: seconds as number,
    transition: isTransition(value.transition) ? value.transition : 'none',
    transitionSeconds: within(value.transitionSeconds, MIN_TRANSITION_SECONDS, MAX_TRANSITION_SECONDS) ? value.transitionSeconds : null,
    framing: parseFraming(value.framing),
    volume: within(value.volume, 0, 1) ? value.volume : null,
  }
}

// 写真・動画の映し方。Shorts の書きかけ（layoutDraft.ts）でも使う
export function parseFraming(value: unknown): ImageFraming | null {
  if (!isRecord(value)) return null
  const { zoom, x, y } = value
  return within(zoom, 1, MAX_IMAGE_ZOOM) && within(x, 0, 1) && within(y, 0, 1) ? { zoom, x, y } : null
}

function parseAudioClip(value: Saved): AudioClip | null {
  const { assetId, url, title, sourceSeconds, at, start, seconds, volume, repeat } = value
  if (!isFileOf('assets', assetId, url) || typeof title !== 'string') return null
  if (!within(sourceSeconds, 0, MAX_SAVED_SECONDS) || !fitsSource(start, seconds, sourceSeconds)) return null
  if (!within(at, 0, MAX_SAVED_SECONDS) || !within(volume, 0, 2)) return null
  if (!within(repeat, 1, MAX_AUDIO_REPEAT) || !Number.isInteger(repeat)) return null
  return {
    key: newKey('audio'),
    assetId: assetId as string,
    url: url as string,
    title,
    sourceSeconds,
    at,
    start: start as number,
    seconds: seconds as number,
    volume,
    repeat,
    fadeOut: value.fadeOut === true,
    beatId: isFileId(value.beatId) ? value.beatId : null,
    ...(isFileId(value.speech) ? { speech: value.speech } : {}),
  }
}

// 字幕の段。段が無い（段を分けられるようになる前に保存した）なら、すべての字幕の見た目を引き継いだ1段にする
function parseSubtitleTracks(edit: Saved): SubtitleTrack[] {
  const tracks = parseList(edit.subtitleTracks, parseSubtitleTrack)
    .filter((track, index, all) => all.findIndex((other) => other.id === track.id) === index)
    .slice(0, MAX_SUBTITLE_TRACKS)
  return tracks.length > 0 ? tracks : [{ id: '1', name: '', position: null, look: parseCaptionStyle(edit.captionStyle) }]
}

function parseSubtitleTrack(value: Saved): SubtitleTrack | null {
  if (typeof value.id !== 'string' || value.id === '') return null
  return {
    id: value.id,
    name: textOf(value.name, MAX_SUBTITLE_TRACK_NAME),
    position: parsePosition(value.position),
    look: parseCaptionStyle(value.look),
  }
}

// 段が分からない字幕は、いちばん上の段に入れる
function parseSubtitle(value: Saved, tracks: SubtitleTrack[]): SubtitleClip | null {
  const { text, at, seconds } = value
  if (typeof text !== 'string' || text.length > MAX_SUBTITLE_LENGTH) return null
  // 場面が増えて上限を超えている間も、字幕は場面と一緒に後ろへ動くので、位置は上限の外でも残す
  if (!within(at, 0, MAX_SAVED_SECONDS) || !within(seconds, MIN_CLIP_SECONDS - 1e-6, MAX_MOVIE_SECONDS)) return null
  const track = (tracks.find(({ id }) => id === value.track) ?? tracks[0])?.id ?? ''
  const spoken = parseSpoken(value.spoken)
  return {
    key: newKey('subtitle'),
    track,
    text,
    at,
    seconds,
    position: parsePosition(value.position),
    style: parseSubtitleStyle(value.style),
    ...(spoken ? { spoken } : {}),
  }
}

function parseSpoken(value: unknown): Spoken | null {
  if (!isRecord(value) || !isFileId(value.id) || typeof value.text !== 'string') return null
  const { id, text, start, end } = value
  return within(start, 0, MAX_SAVED_SECONDS) && within(end, start, MAX_SAVED_SECONDS) ? { id, text, start, end } : null
}

// 字幕1つの見た目。大きさは、すべての字幕の見た目と同じ範囲に収める（バックエンドの MovieSubtitle も同じ範囲だけを受け付ける）
function parseSubtitleStyle(value: unknown): TextStyle | null {
  const style = parseTextStyle(value)
  return style && { ...style, size: clamp(style.size, MIN_CAPTION_SIZE, MAX_CAPTION_SIZE) }
}


// ずっと出す文字。1つの役割につき、はじめの1つだけを読む
function parseFixedTexts(value: unknown): FixedText[] {
  const texts = parseList(value, parseFixedText)
  return texts.filter((text, index) => texts.findIndex((other) => other.role === text.role) === index)
}

function parseFixedText(value: Saved): FixedText | null {
  const role = FIXED_TEXT_ROLES.find((item) => item === value.role)
  if (!role || typeof value.text !== 'string') return null
  const text = textOf(value.text, role === 'bottom' ? MAX_BOTTOM_TEXT_LENGTH : MAX_HEADING_LENGTH)
  return { role, text, position: parsePosition(value.position), style: parseTextStyle(value.style) }
}

// 字幕の見た目。無い（前に保存した）・おかしいなら既定にする
function parseCaptionStyle(value: unknown): CaptionStyle {
  if (!isRecord(value)) return { ...DEFAULT_CAPTION_STYLE }
  const { size, color, band } = value
  const sizeFits = size === null || (within(size, MIN_CAPTION_SIZE, MAX_CAPTION_SIZE) && Number.isInteger(size))
  return sizeFits && isColor(color) && (band === null || isColor(band)) ? { size, color, band } : { ...DEFAULT_CAPTION_STYLE }
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function parsePosition(value: unknown): CaptionPosition | null {
  if (!isRecord(value)) return null
  const { x, y } = value
  return within(x, 0, 1) && within(y, 0, 1) ? { x, y } : null
}

// ---- 使っているファイル

// クリップが使っている素材・動画の URL と名前（同じファイルは1つにまとめる）
export function editSources(edit: MovieEdit): Map<string, string> {
  return new Map([
    ...edit.videoClips.map((clip): [string, string] => [clip.source.url, clip.source.title]),
    ...edit.audioClips.map((clip): [string, string] => [clip.url, clip.title]),
  ])
}
