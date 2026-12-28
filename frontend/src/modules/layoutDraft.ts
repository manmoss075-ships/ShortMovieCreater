// 前の「縦型の動画」の画面が、ブラウザーに残していた書きかけの形。作品に移すとき（movedDraft.ts）だけに読む。Vue も fetch も使わない

import type { Asset, Subtitle, SubtitlePosition, TextStyles } from '../types/api.ts'
import { MAX_BOTTOM_TEXT_LENGTH, MAX_HEADING_LENGTH, MAX_MOVIE_SUBTITLES, MAX_SUBTITLE_LENGTH, type ImageFraming } from './movie.ts'
import { parseFraming } from './movieEdit.ts'
import { choiceOr, isRecord, numberOr, openDraft, parseAsset, parseList, parseTextStyle, type Saved, textOf, wholeNumber, within } from './savedDraft.ts'

// フォームの入力
type LayoutFormDraft = {
  // null なら、素材の名前（もとの動画のタイトル・チャンネル名）のまま
  title: string | null
  artist: string | null
  bottomText: string
  // 画面いっぱいに使うか。手で変えていなければ null で、素材の縦横から決める
  fullScreen: boolean | null
  framing: ImageFraming | null
  imageSeconds: number
  subtitles: Subtitle[]
  // 見た目を読み込めていなければ null
  styles: TextStyles | null
  audio: OverlayAudioDraft | null
}

// 重ねる音声と、その重ね方
type OverlayAudioDraft = {
  asset: Asset
  // volume は %（100 でそのまま）、startSeconds は音声の何秒目から鳴らすか
  settings: { volume: number; keepOriginal: boolean; loop: boolean; startSeconds: number }
}

// title・artist は、素材を選んだときのフォームの初期値。
// asset が null なのは、選んでいた素材が無くなり、入力だけが残っているとき。form が null なのは、フォームをまだ開いていないとき
export type LayoutDraft = { asset: Asset | null; title: string; artist: string; form: LayoutFormDraft | null }

const MAX_AUDIO_START_SECONDS = 3600
const MAX_AUDIO_VOLUME_PERCENT = 200
// 画像を出す長さ（秒）の範囲と既定
const MIN_IMAGE_SECONDS = 1
const MAX_IMAGE_SECONDS = 90
const DEFAULT_IMAGE_SECONDS = 5
const MAX_SHIFT_Y = 1000
const POSITIONS: SubtitlePosition[] = ['center_lower', 'center_middle', 'bottom']
// 字幕の時間の上限（秒）。動画の長さは素材を読み込むまで分からないので、大きすぎる値だけを捨てる
const MAX_SUBTITLE_SECONDS = 6 * 60 * 60

// 読めなければ null。形や範囲のおかしい項目は、捨てるか既定に戻す
export function parseLayoutDraft(text: string): LayoutDraft | null {
  const saved = openDraft(text)
  if (!saved) return null
  const asset = parseAsset(saved.asset, ['image', 'video'])
  const form = isRecord(saved.form) ? parseForm(saved.form) : null
  if (!asset && !form) return null
  return { asset, title: textOf(saved.title, MAX_HEADING_LENGTH), artist: textOf(saved.artist, MAX_HEADING_LENGTH), form }
}

function parseForm(value: Saved): LayoutFormDraft {
  return {
    title: typeof value.title === 'string' ? textOf(value.title, MAX_HEADING_LENGTH) : null,
    artist: typeof value.artist === 'string' ? textOf(value.artist, MAX_HEADING_LENGTH) : null,
    bottomText: textOf(value.bottomText, MAX_BOTTOM_TEXT_LENGTH),
    fullScreen: typeof value.fullScreen === 'boolean' ? value.fullScreen : null,
    framing: parseFraming(value.framing),
    imageSeconds: numberOr(value.imageSeconds, MIN_IMAGE_SECONDS, MAX_IMAGE_SECONDS, DEFAULT_IMAGE_SECONDS),
    subtitles: parseList(value.subtitles, parseSubtitle).slice(0, MAX_MOVIE_SUBTITLES),
    styles: parseStyles(value.styles),
    audio: parseAudio(value.audio),
  }
}

function parseSubtitle(value: Saved): Subtitle | null {
  const { start_seconds, end_seconds, text } = value
  if (typeof text !== 'string') return null
  if (!within(start_seconds, 0, MAX_SUBTITLE_SECONDS) || !within(end_seconds, 0, MAX_SUBTITLE_SECONDS)) return null
  return { start_seconds, end_seconds, text: textOf(text, MAX_SUBTITLE_LENGTH) }
}

// 文字の見た目。どれか1つの文字の見た目でも読めなければ null
function parseStyles(value: unknown): TextStyles | null {
  if (!isRecord(value)) return null
  const title = parseTextStyle(value.title)
  const artist = parseTextStyle(value.artist)
  const bottom = parseTextStyle(value.bottom)
  const subtitle = parseTextStyle(value.subtitle)
  if (!title || !artist || !bottom || !subtitle) return null
  return {
    title,
    artist,
    bottom,
    bottom_shift_y: wholeNumber(value.bottom_shift_y, -MAX_SHIFT_Y, MAX_SHIFT_Y) ?? 0,
    subtitle,
    subtitle_position: choiceOr(value.subtitle_position, POSITIONS, 'center_lower'),
  }
}

function parseAudio(value: unknown): OverlayAudioDraft | null {
  if (!isRecord(value)) return null
  const asset = parseAsset(value.asset, ['audio'])
  if (!asset) return null
  const settings: Saved = isRecord(value.settings) ? value.settings : {}
  return {
    asset,
    settings: {
      volume: numberOr(settings.volume, 0, MAX_AUDIO_VOLUME_PERCENT, 100),
      keepOriginal: typeof settings.keepOriginal === 'boolean' ? settings.keepOriginal : true,
      loop: typeof settings.loop === 'boolean' ? settings.loop : false,
      startSeconds: numberOr(settings.startSeconds, 0, MAX_AUDIO_START_SECONDS, 0),
    },
  }
}
