// 前の画面（縦型の動画・台本・読み上げ）の書きかけを、作品の中身にする計算。Vue も fetch も使わない

import type { Asset, LayoutStylesInfo, ProjectInput, SubtitlePosition, TextStyles } from '../types/api.ts'
import { assetName } from './asset.ts'
import type { Localized } from './i18n.ts'
import type { LayoutDraft } from './layoutDraft.ts'
import { regionsOf } from './layoutPreview.ts'
import {
  audioClipOf,
  type CaptionPosition,
  clamp,
  DEFAULT_FRAMING,
  type FixedText,
  type FixedTextRole,
  MAX_CAPTION_SIZE,
  MAX_SUBTITLE_LENGTH,
  MIN_CAPTION_SIZE,
  MIN_CLIP_SECONDS,
  MOVIE_CANVAS,
  type MovieOrientation,
  newKey,
  snap,
  snapDown,
  type SubtitleClip,
  type VideoClip,
  videoClipOf,
  videoTotal,
} from './movie.ts'
import type { MovieEdit } from './movieEdit.ts'
import { fillMovie } from './music.ts'
import { NARRATION_VOICES } from './narration.ts'
import type { NarrationDraft } from './narrationDraft.ts'
import { emptyEdit, projectInputOf } from './project.ts'
import { newProjectScript, type ProjectScript, savedAi } from './projectAi.ts'
import { isFileId, isRecord, parseList, textOf } from './savedDraft.ts'
import { hasDetails } from './scenarioExample.ts'
import { MAX_INSTRUCTIONS_LENGTH, type ScriptDraft } from './scriptDraft.ts'
import { lookForTrack } from './textLook.ts'

export type DraftKind = 'layout' | 'script' | 'narration'
// 作品に入れられず、そのまま見せるもの
export type Leftover = { label: Localized; text: string }
// 作品の中身（作るものが無ければ null）と、移すときに変えたことの説明
export type Moved = { kind: DraftKind; content: ProjectInput | null; notes: Localized[]; leftovers: Leftover[] }

// 作品の名前の長さ
const TITLE_LENGTH = 40

function titleFrom(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, TITLE_LENGTH)
}

// ---- 縦型の動画

// 読み込んで確かめた素材。seconds は長さ（画像は null）、orientation は向き（正方形・分からないなら null）
export type Measured = { asset: Asset; seconds: number | null; orientation: MovieOrientation | null }

const CANVAS = MOVIE_CANVAS.vertical

// 時間指定の字幕を出していた場所（かたまりの真ん中）
function subtitlePlace(position: SubtitlePosition, size: number, { layout }: LayoutStylesInfo): CaptionPosition {
  const { video, bottom } = regionsOf(layout)
  const { margin, line_spacing } = layout.subtitle
  const y =
    position === 'bottom'
      ? bottom.top + bottom.height / 2
      : position === 'center_middle'
        ? video.top + video.height / 2
        : video.top + video.height - margin - (size * line_spacing) / 2
  return { x: 0.5, y: y / CANVAS.height }
}

function layoutClip(form: LayoutDraft['form'], measured: Measured, title: string, notes: Localized[]): VideoClip {
  const { asset, seconds } = measured
  const base = { type: 'asset' as const, assetId: asset.id, url: asset.url, title }
  const clip =
    seconds === null ? videoClipOf({ ...base, kind: 'image', sourceSeconds: null }, form?.imageSeconds ?? 5) : videoClipOf({ ...base, kind: 'video', sourceSeconds: seconds })
  // 決めていなければ、縦長の素材は画面いっぱいに出していた
  const full = form?.fullScreen ?? measured.orientation === 'vertical'
  if (full) return { ...clip, framing: form?.framing ?? DEFAULT_FRAMING }
  if (form?.framing) {
    notes.push({
      en: 'Zoom and position inside the middle frame could not be carried over, so the whole picture is shown.',
      ja: '真ん中の枠の中での拡大と位置は引き継げないので、映像の全体を入れてあります。',
    })
  }
  return clip
}

// info は、決まった見た目と場所（保存した見た目か、はじめの見た目）。
// source・audio は、書きかけの素材。無くなっていた・読めなかったなら null
export function movedLayout(draft: LayoutDraft, source: Measured | null, audio: Measured | null, info: LayoutStylesInfo, nameOf: (text: Localized) => string): Moved {
  const { form } = draft
  const notes: Localized[] = []
  if (draft.asset && !source) notes.push({ en: `"${nameOf(assetName(draft.asset))}" was deleted or could not be read, so it is left out.`, ja: `「${nameOf(assetName(draft.asset))}」は、削除されたか読み込めないので、入っていません。` })
  if (form?.audio && !audio) notes.push({ en: 'The audio was deleted or could not be read, so it is left out.', ja: '重ねる音声は、削除されたか読み込めないので、入っていません。' })

  const texts: Record<FixedTextRole, string> = {
    title: form?.title ?? draft.title,
    artist: form?.artist ?? draft.artist,
    bottom: form?.bottomText ?? '',
  }
  const name = titleFrom(texts.title) || (draft.asset ? titleFrom(nameOf(assetName(draft.asset))) : '')
  const edit: MovieEdit = emptyEdit(name)
  if (source) edit.videoClips = [layoutClip(form, source, nameOf(assetName(source.asset)), notes)]

  const styles: TextStyles = form?.styles ?? info.styles
  edit.fixedTexts = (Object.keys(texts) as FixedTextRole[]).flatMap((role): FixedText[] => {
    if (texts[role].trim() === '') return []
    const same = JSON.stringify(styles[role]) === JSON.stringify(info.styles[role])
    const { bottom } = regionsOf(info.layout)
    const moved = role === 'bottom' && styles.bottom_shift_y !== info.styles.bottom_shift_y
    const y = clamp((bottom.top + bottom.height / 2 + styles.bottom_shift_y) / CANVAS.height, 0, 1)
    return [{ role, text: texts[role], position: moved ? { x: 0.5, y } : null, style: same ? null : styles[role] }]
  })

  const [track] = edit.subtitleTracks
  const written = (form?.subtitles ?? []).filter((item) => item.text.trim() !== '')
  if (track && written.length > 0) {
    const style = { ...styles.subtitle, size: Math.round(clamp(styles.subtitle.size, MIN_CAPTION_SIZE, MAX_CAPTION_SIZE)) }
    const clips = written.map(({ start_seconds, end_seconds, text }) => subtitleClip(track.id, text, snap(start_seconds), snap(end_seconds - start_seconds)))
    const placed = lookForTrack(clips, track, style)
    edit.subtitles = placed.subtitles
    edit.subtitleTracks = [{ ...placed.track, position: subtitlePlace(styles.subtitle_position, style.size, info) }]
  }

  if (form?.audio && audio?.seconds) {
    const { settings } = form.audio
    const start = settings.startSeconds < audio.seconds - MIN_CLIP_SECONDS ? snap(settings.startSeconds) : 0
    const { asset } = audio
    const clip = {
      ...audioClipOf({ assetId: asset.id, url: asset.url, title: nameOf(assetName(asset)), sourceSeconds: audio.seconds }, 0),
      start,
      seconds: snapDown(audio.seconds - start),
      volume: settings.volume / 100,
    }
    edit.audioClips = [settings.loop ? fillMovie(clip, videoTotal(edit.videoClips)) : clip]
    if (!settings.keepOriginal) edit.originalVolume = 0
  }
  return { kind: 'layout', content: projectInputOf(edit), notes, leftovers: [] }
}

function subtitleClip(track: string, text: string, at: number, seconds: number): SubtitleClip {
  return { key: newKey('subtitle'), track, text, at, seconds: Math.max(MIN_CLIP_SECONDS, seconds), position: null, style: null }
}

// ---- 台本

export function movedScript(draft: ScriptDraft, nameOf: (text: Localized) => string): Moved {
  const { script, sceneRevision } = draft
  const revisions = [
    draft.revision.trim(),
    sceneRevision ? nameOf({ en: `Scene ${sceneRevision.index + 1}: ${sceneRevision.text}`, ja: `場面${sceneRevision.index + 1}: ${sceneRevision.text}` }) : '',
  ]
  const project: ProjectScript = {
    ...newProjectScript(draft.theme, draft.orientation),
    durationSeconds: draft.durationSeconds,
    instructions: draft.instructions,
    details: draft.details,
    assets: draft.assets,
    script,
    revision: revisions.filter(Boolean).join('\n').slice(0, MAX_INSTRUCTIONS_LENGTH),
  }
  const empty = !script && !project.theme.trim() && !project.instructions.trim() && !hasDetails(project.details) && project.assets.length === 0
  if (empty) return { kind: 'script', content: null, notes: [], leftovers: [] }
  const edit = { ...emptyEdit(titleFrom(script?.title || project.theme)), orientation: draft.orientation }
  return { kind: 'script', content: { ...projectInputOf(edit), ...savedAi({ script: project, waits: [] }, edit) }, notes: [], leftovers: [] }
}

// ---- 読み上げ

// 最後の行を出す長さ（秒）。文字の数から決める
const SECONDS_PER_LETTER = 0.15
const MIN_LINE_SECONDS = 2
const MAX_LINE_SECONDS = 15

// 字幕1つに入る長さまでの文に分ける。なるべく文の終わりで分ける
function splitText(text: string): string[] {
  const parts: string[] = []
  let part = ''
  for (const sentence of text.trim().match(/[^。．.!?！？\n]*[。．.!?！？\n]*/g) ?? []) {
    if ((part + sentence).length > MAX_SUBTITLE_LENGTH && part.trim()) {
      parts.push(part.trim())
      part = ''
    }
    part += sentence
    while (part.length > MAX_SUBTITLE_LENGTH) {
      parts.push(part.slice(0, MAX_SUBTITLE_LENGTH).trim())
      part = part.slice(MAX_SUBTITLE_LENGTH)
    }
  }
  if (part.trim()) parts.push(part.trim())
  return parts.filter(Boolean)
}

export function movedNarration(draft: NarrationDraft, nameOf: (text: Localized) => string): Moved {
  const lines = (draft.script?.lines ?? []).filter((line) => line.text.trim() !== '').sort((a, b) => a.start_seconds - b.start_seconds)
  const edit = emptyEdit(titleFrom(draft.script?.title || draft.theme))
  const track = edit.subtitleTracks[0]?.id ?? ''
  let end = 0
  for (const [index, line] of lines.entries()) {
    const at = Math.max(snap(line.start_seconds), end)
    const next = lines[index + 1]?.start_seconds ?? 0
    const length = next > at + MIN_CLIP_SECONDS ? next - at : clamp(line.text.length * SECONDS_PER_LETTER, MIN_LINE_SECONDS, MAX_LINE_SECONDS)
    const parts = splitText(line.text)
    for (const [order, part] of parts.entries()) {
      const from = snap(at + (length * order) / parts.length)
      end = snap(Math.max(at + (length * (order + 1)) / parts.length, from + MIN_CLIP_SECONDS))
      edit.subtitles.push(subtitleClip(track, part, from, snap(end - from)))
    }
  }
  const deliveries = lines.filter((line) => line.delivery.trim()).map((line) => `${line.text.trim().replace(/\s+/g, ' ').slice(0, 20)}: ${line.delivery.trim()}`)
  const voice = NARRATION_VOICES.find(({ value }) => value === draft.voice && value !== 'kore')
  const leftovers: Leftover[] = [
    { label: { en: 'Theme', ja: 'テーマ' }, text: draft.theme.trim() },
    { label: { en: 'Instructions', ja: '指示' }, text: draft.instructions.trim() },
    { label: { en: 'Tone of voice', ja: '声の調子' }, text: draft.script?.voice_style.trim() ?? '' },
    { label: { en: 'How to read each line', ja: '行ごとの読み方' }, text: deliveries.join('\n') },
    { label: { en: 'Voice', ja: '声' }, text: voice ? nameOf(voice.label) : '' },
  ]
  const written = edit.subtitles.length > 0
  return {
    kind: 'narration',
    content: written ? projectInputOf(edit) : null,
    notes: written
      ? [{ en: 'The lines are subtitles now. Add scenes, then use "Read all subtitles with an AI voice" to hear them.', ja: '読み上げる文は字幕にしました。場面を足してから「字幕をすべてAIの声で読み上げる」を押すと、声にできます。' }]
      : [],
    leftovers: leftovers.filter((item) => item.text !== ''),
  }
}

// ---- 移したことの知らせ。閉じるまでブラウザーに残す

export type MovedNotice = { id: string; kind: DraftKind; project: { id: string; title: string } | null; notes: Localized[]; leftovers: Leftover[] }

const KIND_LABELS: Record<DraftKind, Localized> = {
  layout: { en: 'vertical video', ja: '縦型の動画' },
  script: { en: 'script', ja: '台本' },
  narration: { en: 'text to read aloud', ja: '読み上げる文' },
}

export function movedMessage({ kind, project }: MovedNotice): Localized {
  const label = KIND_LABELS[kind]
  if (!project) return { en: `Your unfinished ${label.en} could not become a project. Copy what you need.`, ja: `書きかけの${label.ja}は、作品にできるところがありませんでした。要るものは写してください。` }
  const title = project.title || null
  return {
    en: `Your unfinished ${label.en} is now ${title ? `the project "${title}"` : 'a project'}.`,
    ja: `書きかけの${label.ja}を、${title ? `作品「${title}」` : '新しい作品'}に移しました。`,
  }
}

function parseLocalized(value: unknown): Localized | null {
  return isRecord(value) && typeof value.en === 'string' && typeof value.ja === 'string' ? { en: value.en, ja: value.ja } : null
}

export function parseNotices(text: string | null): MovedNotice[] {
  try {
    return parseList(JSON.parse(text ?? '[]'), (item): MovedNotice | null => {
      const kind = (Object.keys(KIND_LABELS) as DraftKind[]).find((name) => name === item.kind)
      if (typeof item.id !== 'string' || !kind) return null
      const project = isRecord(item.project) && isFileId(item.project.id) ? { id: item.project.id, title: textOf(item.project.title) } : null
      return {
        id: item.id,
        kind,
        project,
        notes: parseList(item.notes, parseLocalized),
        leftovers: parseList(item.leftovers, (left): Leftover | null => {
          const label = parseLocalized(left.label)
          return label ? { label, text: textOf(left.text) } : null
        }),
      }
    })
  } catch {
    return []
  }
}
