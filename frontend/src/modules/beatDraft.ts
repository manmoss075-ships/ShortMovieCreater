// Beat Editor の書きかけ（保存していないビート）を、ブラウザーに残す形。Vue も fetch も使わない

import type { BeatClip, BeatRow, BeatStep } from '../types/api.ts'
import {
  type BeatState,
  GENRE_IDS,
  GENRES,
  INSTRUMENT_IDS,
  INSTRUMENTS,
  isPitched,
  MAX_BARS,
  MAX_BPM,
  MAX_CLIPS_PER_TRACK,
  MAX_EXPORT_SECONDS,
  MAX_PATTERNS,
  MAX_ROWS,
  MAX_TRACKS,
  MIN_BPM,
  newRow,
  noteToMidi,
  type PatternState,
  type RowState,
  STEPS_PER_BAR,
  stepSeconds,
  type TrackState,
} from './beat.ts'
import { isFileId, isRecord, numberOr, openDraft, parseList, type Saved, serializeDraft, textOf, within } from './savedDraft.ts'

// beatId は、直していた保存したビートのID。まだ保存していないビートなら null
export type BeatDraft = { beatId: string | null; beat: BeatState }

// 名前の長さの上限。バックエンドの BeatInput と同じ値
const MAX_NAME_LENGTH = 100
// Clip を置ける位置の上限（マス）。いちばん速いテンポで、アレンジの長さの上限になるところ
const MAX_CLIP_END = Math.round(MAX_EXPORT_SECONDS / stepSeconds(MAX_BPM))

// 画面だけで使うもの（行の key と、Track の開閉）は残さない
export function serializeBeatDraft({ beatId, beat }: BeatDraft): string {
  return serializeDraft({
    beatId,
    beat: {
      ...beat,
      patterns: beat.patterns.map((pattern) => ({
        ...pattern,
        rows: pattern.rows.map(({ instrument, volume, steps }) => ({ instrument, volume, steps })),
      })),
      tracks: beat.tracks.map(({ id, name, volume, muted, solo, clips }) => ({ id, name, volume, muted, solo, clips })),
    },
  })
}

// 読めなければ null。形や範囲のおかしいパターン・行・Clip は捨て、ほかの項目は既定に戻す
export function parseBeatDraft(text: string): BeatDraft | null {
  const saved = openDraft(text)
  if (!saved || !isRecord(saved.beat)) return null
  const value = saved.beat
  if (!Array.isArray(value.patterns) || !Array.isArray(value.tracks)) return null
  const genre = GENRE_IDS.find((id) => id === value.genre) ?? null
  const bpm = within(value.bpm, MIN_BPM, MAX_BPM) ? Math.round(value.bpm) : GENRES[genre ?? 'trap'].bpm
  const tracks = uniqueById(parseList(value.tracks, parseTrack)).slice(0, MAX_TRACKS)
  const patterns = uniqueById(parseList(value.patterns, (item) => parsePattern(item, tracks))).slice(0, MAX_PATTERNS)
  // 指すパターンが無い Clip と、ID が重なった Clip は捨てる
  const clipIds = new Set<string>()
  for (const track of tracks) {
    track.clips = track.clips.filter((clip) => {
      if (clipIds.has(clip.id) || (clip.pattern_id !== null && !patterns.some((pattern) => pattern.id === clip.pattern_id))) return false
      clipIds.add(clip.id)
      return true
    })
  }
  return {
    beatId: isFileId(saved.beatId) ? saved.beatId : null,
    beat: { name: textOf(value.name, MAX_NAME_LENGTH), bpm, genre, patterns, tracks },
  }
}

function uniqueById<T extends { id: string }>(list: T[]): T[] {
  return list.filter((item, index) => list.findIndex((other) => other.id === item.id) === index)
}

// パターン・Track・Clip のID（バックエンドの PART_ID_PATTERN と同じ）
function isPartId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)
}

function wholeWithin(value: unknown, low: number, high: number): value is number {
  return within(value, low, high) && Number.isInteger(value)
}

function parseTrack(value: Saved): TrackState | null {
  const name = textOf(value.name, MAX_NAME_LENGTH)
  if (!isPartId(value.id) || !name) return null
  return {
    id: value.id,
    name,
    volume: numberOr(value.volume, 0, 1, 1),
    muted: value.muted === true,
    solo: value.solo === true,
    collapsed: false,
    clips: parseList(value.clips, parseClip).slice(0, MAX_CLIPS_PER_TRACK),
  }
}

// パターンか音声の素材の、どちらか一方だけを指す Clip を読む
function parseClip(value: Saved): BeatClip | null {
  const { id, start_step, length_steps, pattern_id, asset_id } = value
  if (!isPartId(id) || !wholeWithin(start_step, 0, MAX_CLIP_END) || !wholeWithin(length_steps, 1, MAX_CLIP_END)) return null
  if (start_step + length_steps > MAX_CLIP_END) return null
  if (isPartId(pattern_id) && asset_id === null) return { id, start_step, length_steps, pattern_id, asset_id, offset_seconds: 0 }
  if (isFileId(asset_id) && pattern_id === null) {
    return { id, start_step, length_steps, pattern_id, asset_id, offset_seconds: numberOr(value.offset_seconds, 0, Infinity, 0) }
  }
  return null
}

function parsePattern(value: Saved, tracks: TrackState[]): PatternState | null {
  const { id, bars } = value
  const name = textOf(value.name, MAX_NAME_LENGTH)
  if (!isPartId(id) || !name || !wholeWithin(bars, 1, MAX_BARS)) return null
  return {
    id,
    name,
    bars,
    rows: parseList(value.rows, (row) => parseRow(row, bars)).slice(0, MAX_ROWS),
    // 属する Track が読めなければ、最初の Track に入れる
    trackId: (tracks.find((track) => track.id === value.trackId) ?? tracks[0])?.id ?? '',
  }
}

// マスの数が小節の数と合わない行は捨てる
function parseRow(value: Saved, bars: number): RowState | null {
  const instrument = INSTRUMENT_IDS.find((id) => id === value.instrument)
  if (!instrument || !Array.isArray(value.steps) || value.steps.length !== bars * STEPS_PER_BAR) return null
  const row = newRow(instrument, bars)
  return {
    ...row,
    volume: numberOr(value.volume, 0, 1, row.volume),
    steps: value.steps.map((step: unknown) => (isRecord(step) ? parseStep(step, instrument) : null)),
  }
}

// 点いているマス。音程のある音の高さが、その音で選べる範囲になければ、基本の高さにする
function parseStep(value: Saved, instrument: BeatRow['instrument']): BeatStep {
  if (!isPitched(instrument)) return { note: null }
  const info = INSTRUMENTS[instrument]
  const midi = typeof value.note === 'string' ? noteToMidi(value.note) : null
  const fits = within(midi, noteToMidi(info.lowest) ?? 0, noteToMidi(info.highest) ?? 0)
  return { note: fits ? (value.note as string) : info.defaultNote }
}
