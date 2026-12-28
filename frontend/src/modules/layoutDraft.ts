// Shorts の書きかけ（選んだ素材と、縦型のフォームの入力のすべて）を、ブラウザーに残す形。Vue も fetch も使わない

import type { Asset, Subtitle, SubtitlePosition, TextStyle, TextStyles } from '../types/api.ts'
import { DEFAULT_LAYOUT_IMAGE_SECONDS, MAX_LAYOUT_IMAGE_SECONDS, MIN_LAYOUT_IMAGE_SECONDS } from './layoutPreview.ts'
import { MAX_SHIFT_Y, MAX_TEXT_SIZE, MIN_SHIFT_Y, MIN_TEXT_SIZE, SUBTITLE_POSITIONS } from './layoutStyle.ts'
import type { ImageFraming } from './movie.ts'
import { parseFraming } from './movieEdit.ts'
import { defaultOverlayAudioSettings, MAX_AUDIO_VOLUME_PERCENT, type OverlayAudioSettings } from './overlayAudio.ts'
import { choiceOr, isRecord, numberOr, openDraft, parseAsset, parseList, plainCopy, type Saved, serializeDraft, textOf, within } from './savedDraft.ts'
import { MAX_SUBTITLES } from './subtitles.ts'

// フォームの入力。項目を足すときは、ここと、下の parseForm() と、useLayoutForm の readForm() に足す
export type LayoutFormDraft = {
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
export type OverlayAudioDraft = { asset: Asset; settings: OverlayAudioSettings }

// title・artist は、素材を選んだときのフォームの初期値。
// asset が null なのは、選んでいた素材が無くなり、入力だけが残っているとき。form が null なのは、フォームをまだ開いていないとき
export type LayoutDraft = { asset: Asset | null; title: string; artist: string; form: LayoutFormDraft | null }

// バックエンドの LayoutRequest・Subtitle・OverlayAudio と同じ上限
const MAX_TITLE_LENGTH = 200
const MAX_BOTTOM_TEXT_LENGTH = 2000
const MAX_SUBTITLE_LENGTH = 200
const MAX_AUDIO_START_SECONDS = 3600
// 字幕の時間の上限（秒）。動画の長さは素材を読み込むまで分からないので、大きすぎる値だけを捨てる
const MAX_SUBTITLE_SECONDS = 6 * 60 * 60

export function serializeLayoutDraft(draft: LayoutDraft): string {
  return serializeDraft(draft)
}

// 読めなければ null。形や範囲のおかしい項目は、捨てるか既定に戻す
export function parseLayoutDraft(text: string): LayoutDraft | null {
  const saved = openDraft(text)
  if (!saved) return null
  const asset = parseAsset(saved.asset, ['image', 'video'])
  const form = isRecord(saved.form) ? parseForm(saved.form) : null
  if (!asset && !form) return null
  return { asset, title: textOf(saved.title, MAX_TITLE_LENGTH), artist: textOf(saved.artist, MAX_TITLE_LENGTH), form }
}

function parseForm(value: Saved): LayoutFormDraft {
  return {
    title: typeof value.title === 'string' ? textOf(value.title, MAX_TITLE_LENGTH) : null,
    artist: typeof value.artist === 'string' ? textOf(value.artist, MAX_TITLE_LENGTH) : null,
    bottomText: textOf(value.bottomText, MAX_BOTTOM_TEXT_LENGTH),
    fullScreen: typeof value.fullScreen === 'boolean' ? value.fullScreen : null,
    framing: parseFraming(value.framing),
    imageSeconds: numberOr(value.imageSeconds, MIN_LAYOUT_IMAGE_SECONDS, MAX_LAYOUT_IMAGE_SECONDS, DEFAULT_LAYOUT_IMAGE_SECONDS),
    subtitles: parseList(value.subtitles, parseSubtitle).slice(0, MAX_SUBTITLES),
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

// 文字の見た目。どれか1つの文字の見た目でも読めなければ null（既定の見た目を読み直して入れる）
function parseStyles(value: unknown): TextStyles | null {
  if (!isRecord(value)) return null
  const title = parseStyle(value.title)
  const artist = parseStyle(value.artist)
  const bottom = parseStyle(value.bottom)
  const subtitle = parseStyle(value.subtitle)
  if (!title || !artist || !bottom || !subtitle) return null
  return {
    title,
    artist,
    bottom,
    bottom_shift_y: wholeNumber(value.bottom_shift_y, MIN_SHIFT_Y, MAX_SHIFT_Y) ?? 0,
    subtitle,
    subtitle_position: choiceOr<SubtitlePosition>(value.subtitle_position, SUBTITLE_POSITIONS.map((position) => position.id), 'center_lower'),
  }
}

function parseStyle(value: unknown): TextStyle | null {
  if (!isRecord(value)) return null
  const { color, highlight } = value
  const size = wholeNumber(value.size, MIN_TEXT_SIZE, MAX_TEXT_SIZE)
  if (size === null || !isColor(color) || !(highlight === '' || isColor(highlight))) return null
  return { size, color, family: choiceOr(value.family, ['gothic', 'mincho'], 'gothic'), bold: value.bold === true, highlight }
}

// 数なら、範囲の中の整数にそろえる（入力の途中の「0」や「1000」のために、ほかの見た目まで捨てないように）
function wholeNumber(value: unknown, low: number, high: number): number | null {
  return typeof value === 'number' ? Math.min(Math.max(Math.round(value), low), high) : null
}

// 色。画面で選ぶと #rrggbb だが、layout.toml には #rgb や色の名前でも書ける
function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(value)
}

function parseAudio(value: unknown): OverlayAudioDraft | null {
  if (!isRecord(value)) return null
  const asset = parseAsset(value.asset, ['audio'])
  if (!asset) return null
  const settings: Saved = isRecord(value.settings) ? value.settings : {}
  const base = defaultOverlayAudioSettings()
  return {
    asset,
    settings: {
      volume: numberOr(settings.volume, 0, MAX_AUDIO_VOLUME_PERCENT, base.volume),
      keepOriginal: typeof settings.keepOriginal === 'boolean' ? settings.keepOriginal : base.keepOriginal,
      loop: typeof settings.loop === 'boolean' ? settings.loop : base.loop,
      startSeconds: numberOr(settings.startSeconds, 0, MAX_AUDIO_START_SECONDS, base.startSeconds),
    },
  }
}

// 選んでいた素材が無くなったとき、次に選ぶ素材に引き継ぐ入力。
// その素材に合わせたもの（素材の名前のままのタイトル・アーティスト名、画面いっぱい、拡大と位置）は引き継がない
export function carriedForm(draft: LayoutDraft): LayoutFormDraft | null {
  if (!draft.form) return null
  const { title, artist } = draft.form
  return plainCopy({
    ...draft.form,
    title: title === draft.title ? null : title,
    artist: artist === draft.artist ? null : artist,
    fullScreen: null,
    framing: null,
  })
}
