import type { BeatGenre, BeatInput, BeatInstrument, BeatStep, BeatTrack } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 1拍（4分音符）のマスの数。32分音符の刻み
export const STEPS_PER_BEAT = 8
// 1小節のマスの数（32分音符で32マス）。バックエンドの STEPS_PER_BAR と同じ値
export const STEPS_PER_BAR = STEPS_PER_BEAT * 4
// バックエンドの BeatInput の範囲と同じ値。MAX_ROWS は打ち込みの行（音）の数の上限
export const MAX_BARS = 4
export const MAX_ROWS = 16
// Timeline の Track（Drums・Bass など）の数の上限
export const MAX_TRACKS = 16
export const MIN_BPM = 40
export const MAX_BPM = 240
// 書き出せる長さの上限（秒）。バックエンドが受け付ける WAV の大きさ（ステレオで3分ほど）に収める
export const MAX_EXPORT_SECONDS = 180
// 「秒数で決める」ときの選択肢
export const EXPORT_SECONDS_CHOICES = [15, 30, 60]
// 「くり返す」ときの上限
export const MAX_REPEAT = 64
// パッドを叩くキー。上の行から順に、1行目のパッドに a、2行目に s … と割り当てる（行の上限の16個）
export const PAD_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'z', 'x', 'c', 'v', 'b', 'n', 'm']

export type InstrumentInfo = {
  label: Localized
  // frontend/public/beat-samples/ の中のファイル名
  file: string
  // 音程のある音は、ファイルの音の高さ（backend/tools/make_beat_samples.py で作った高さ）。ドラムは null
  root: string | null
  // マスを点けたときの高さ（音程のある音だけ）
  defaultNote: string
  // 選べる高さの範囲
  lowest: string
  highest: string
  defaultVolume: number
  // 新しい音が鳴ったら、前の音を止める（808ベースは1音ずつ鳴らす）
  mono: boolean
  // 種類を切り替えられる仲間（キック・スネア・ハイハット）。行の打ち込みを残したまま、仲間の別の種類に替えられる
  family: InstrumentFamily | null
}

export type InstrumentFamily = 'kick' | 'snare' | 'hihat'


// 同梱の音。並び順どおりに「音を追加」の選択肢に出す
export const INSTRUMENTS: Record<BeatInstrument, InstrumentInfo> = {
  kick: drum({ en: 'Kick (standard)', ja: 'キック（標準）' }, 'kick.wav', 0.9, 'kick'),
  kick_punch: drum({ en: 'Kick (punch)', ja: 'キック（パンチ）' }, 'kick-punch.wav', 0.85, 'kick'),
  kick_boom: drum({ en: 'Kick (boom)', ja: 'キック（ブーム）' }, 'kick-boom.wav', 0.85, 'kick'),
  kick_acoustic: drum({ en: 'Kick (acoustic)', ja: 'キック（生ドラム）' }, 'kick-acoustic.wav', 0.9, 'kick'),
  snare: drum({ en: 'Snare (standard)', ja: 'スネア（標準）' }, 'snare.wav', 0.7, 'snare'),
  snare_tight: drum({ en: 'Snare (tight)', ja: 'スネア（タイト）' }, 'snare-tight.wav', 0.65, 'snare'),
  snare_fat: drum({ en: 'Snare (fat)', ja: 'スネア（ファット）' }, 'snare-fat.wav', 0.7, 'snare'),
  snare_lofi: drum({ en: 'Snare (lo-fi)', ja: 'スネア（ローファイ）' }, 'snare-lofi.wav', 0.7, 'snare'),
  clap: drum({ en: 'Clap', ja: 'クラップ' }, 'clap.wav', 0.7),
  hihat_closed: drum({ en: 'Hi-hat (closed)', ja: 'ハイハット（クローズ）' }, 'hihat-closed.wav', 0.45, 'hihat'),
  hihat_tight: drum({ en: 'Hi-hat (tight)', ja: 'ハイハット（タイト）' }, 'hihat-tight.wav', 0.45, 'hihat'),
  hihat_soft: drum({ en: 'Hi-hat (soft)', ja: 'ハイハット（ソフト）' }, 'hihat-soft.wav', 0.45, 'hihat'),
  hihat_half: drum({ en: 'Hi-hat (half-open)', ja: 'ハイハット（ハーフ）' }, 'hihat-half.wav', 0.4, 'hihat'),
  hihat_open: drum({ en: 'Hi-hat (open)', ja: 'ハイハット（オープン）' }, 'hihat-open.wav', 0.4, 'hihat'),
  tom_low: drum({ en: 'Tom (low)', ja: 'タム（ロー）' }, 'tom-low.wav', 0.7),
  tom_high: drum({ en: 'Tom (high)', ja: 'タム（ハイ）' }, 'tom-high.wav', 0.7),
  rimshot: drum({ en: 'Rimshot', ja: 'リムショット' }, 'rimshot.wav', 0.6),
  crash: drum({ en: 'Crash', ja: 'クラッシュ' }, 'crash.wav', 0.4),
  bass_808: {
    label: { en: '808 bass', ja: '808ベース' },
    file: '808.wav',
    root: 'C2',
    defaultNote: 'C2',
    lowest: 'C1',
    highest: 'C4',
    defaultVolume: 0.8,
    mono: true,
    family: null,
  },
  air_horn: {
    label: { en: 'Air horn', ja: 'エアホーン' },
    file: 'air-horn.wav',
    root: 'C5',
    defaultNote: 'C5',
    lowest: 'C4',
    highest: 'C6',
    defaultVolume: 0.5,
    mono: false,
    family: null,
  },
  piano: {
    label: { en: 'Piano', ja: 'ピアノ' },
    file: 'piano.wav',
    root: 'C4',
    defaultNote: 'C4',
    lowest: 'C3',
    highest: 'C6',
    defaultVolume: 0.6,
    mono: false,
    family: null,
  },
  synth: {
    label: { en: 'Synth', ja: 'シンセ' },
    file: 'synth.wav',
    root: 'C4',
    defaultNote: 'C4',
    lowest: 'C3',
    highest: 'C6',
    defaultVolume: 0.5,
    mono: false,
    family: null,
  },
}

function drum(label: Localized, file: string, defaultVolume: number, family: InstrumentFamily | null = null): InstrumentInfo {
  return { label, file, root: null, defaultNote: '', lowest: '', highest: '', defaultVolume, mono: false, family }
}

export const INSTRUMENT_IDS = Object.keys(INSTRUMENTS) as BeatInstrument[]

// 同じ仲間の種類を、並び順どおりに返す。仲間の無い音は、その音だけ
export function variantsOf(instrument: BeatInstrument): BeatInstrument[] {
  const family = INSTRUMENTS[instrument].family
  return family ? INSTRUMENT_IDS.filter((id) => INSTRUMENTS[id].family === family) : [instrument]
}

// 同じ仲間の、次（direction が 1）か前（-1）の種類。端まで行ったら反対の端に戻る
export function nextVariant(instrument: BeatInstrument, direction: 1 | -1): BeatInstrument {
  const variants = variantsOf(instrument)
  const index = variants.indexOf(instrument)
  return variants[(index + direction + variants.length) % variants.length]
}

export function isPitched(instrument: BeatInstrument): boolean {
  return INSTRUMENTS[instrument].root !== null
}

// 画面で扱う1行（音）。key は v-for と音を鳴らす部品を見分けるためのもので、保存しない。
// trackId は、行が属する Timeline の Track
export type RowState = BeatTrack & { key: string; trackId: string }

// Timeline の Track（Drums・Bass など）。行をまとめ、ミュート・ソロ・音量をまとめてかける。
// 項目はバックエンドの保存形式（feat/beat-store の BeatTrack）に合わせてある。collapsed は画面だけで使う（開閉）
export type TrackState = {
  id: string
  name: string
  volume: number
  muted: boolean
  solo: boolean
  collapsed: boolean
}

export type BeatPattern = {
  name: string
  bpm: number
  bars: number
  genre: BeatGenre | null
  // 打ち込みの行。どの行も、tracks の並び順どおりに Track ごとにまとめて並べておく（パッドのキーは、この並び順で振る）
  rows: RowState[]
  tracks: TrackState[]
}

// 文言を今の言語にする関数（呼ぶ側の t()）。modules は言語を知らないので、受け取って使う
export type Translate = (text: Localized) => string

// 既定の Track の分け方。並び順どおりに Track を並べる
export type TrackKind = 'drums' | 'bass' | 'melody' | 'fx'

export const TRACK_KINDS: Record<TrackKind, { label: Localized }> = {
  drums: { label: { en: 'Drums', ja: 'ドラム' } },
  bass: { label: { en: 'Bass', ja: 'ベース' } },
  melody: { label: { en: 'Melody', ja: 'メロディー' } },
  fx: { label: { en: 'FX', ja: '効果音' } },
}

const TRACK_KIND_IDS = Object.keys(TRACK_KINDS) as TrackKind[]

// 音を、既定ではどの Track に入れるか。808ベースは Bass、ピアノ・シンセは Melody、エアホーンは FX、ほかはドラムの音
export function trackKindOf(instrument: BeatInstrument): TrackKind {
  if (instrument === 'bass_808') return 'bass'
  if (instrument === 'piano' || instrument === 'synth') return 'melody'
  if (instrument === 'air_horn') return 'fx'
  return 'drums'
}

let nextKey = 0
function newKey(prefix: string): string {
  nextKey += 1
  return `${prefix}-${nextKey}`
}

export function newTrackState(name: string): TrackState {
  return { id: newKey('track'), name, volume: 1, muted: false, solo: false, collapsed: false }
}

export function newRow(instrument: BeatInstrument, bars: number, trackId: string): RowState {
  return {
    key: newKey('row'),
    trackId,
    instrument,
    volume: INSTRUMENTS[instrument].defaultVolume,
    steps: Array.from({ length: bars * STEPS_PER_BAR }, () => null),
  }
}

// Track の決まっていない行を、既定の分け方で Track に振り分ける。Track は使う分だけ、TRACK_KINDS の順に作る。
// 行は Track ごとにまとめて並べ直す（同じ Track の中では、もとの並び順のまま）
export function assignTracks(
  rows: Omit<RowState, 'trackId'>[],
  translate: Translate,
): { rows: RowState[]; tracks: TrackState[] } {
  const tracks: TrackState[] = []
  const ordered: RowState[] = []
  for (const kind of TRACK_KIND_IDS) {
    const members = rows.filter((row) => trackKindOf(row.instrument) === kind)
    if (members.length === 0) continue
    const track = newTrackState(translate(TRACK_KINDS[kind].label))
    tracks.push(track)
    ordered.push(...members.map((row) => ({ ...row, trackId: track.id })))
  }
  return { rows: ordered, tracks }
}

// 行を、その Track の最後の行の後ろに入れる。Track にまだ行が無ければ、後ろの Track の行より前に入れる
export function insertRow(pattern: BeatPattern, row: RowState): void {
  const order = pattern.tracks.map((track) => track.id)
  const rank = order.indexOf(row.trackId)
  const index = pattern.rows.findIndex((other) => order.indexOf(other.trackId) > rank)
  if (index < 0) pattern.rows.push(row)
  else pattern.rows.splice(index, 0, row)
}

// その Track に属する行
export function rowsOf(pattern: BeatPattern, trackId: string): RowState[] {
  return pattern.rows.filter((row) => row.trackId === trackId)
}

// 再生・書き出しで鳴らす行の大きさ（行の音量 × Track の音量）。ミュートの Track と、
// どれかの Track がソロのときのソロでない Track の行は 0（鳴らさない）
export function rowGain(pattern: BeatPattern, row: RowState): number {
  const track = pattern.tracks.find((item) => item.id === row.trackId)
  if (!track) return row.volume
  const soloing = pattern.tracks.some((item) => item.solo)
  if (track.muted || (soloing && !track.solo)) return 0
  return row.volume * track.volume
}

// 試しに鳴らす・パッドを叩くときの大きさ。ミュート・ソロにかかわらず鳴らし、Track の音量だけかける
export function auditionGain(pattern: BeatPattern, row: RowState): number {
  const track = pattern.tracks.find((item) => item.id === row.trackId)
  return row.volume * (track?.volume ?? 1)
}

type GenreInfo = {
  label: string
  bpm: number
  // 並べる行（音）
  instruments: BeatInstrument[]
  // 点けておくマス（32分音符の刻みの番号。1拍は8マス）。音程のある音は高さも
  hits: { instrument: BeatInstrument; steps: number[]; note?: string }[]
}

// ジャンルごとの見本。並び順どおりに選ぶ欄に出す。選ぶと、そのテンポと打ち込みの1小節に入れ替わる
export const GENRES: Record<BeatGenre, GenreInfo> = {
  // ゆったりしたテンポで、2拍目と4拍目に強いスネア。裏の16分を少し遅らせて跳ねさせる
  boom_bap: {
    label: 'Boom Bap',
    bpm: 90,
    instruments: ['kick', 'snare', 'hihat_closed', 'hihat_open'],
    hits: [
      { instrument: 'kick', steps: [0, 7, 20, 23] },
      { instrument: 'snare', steps: [8, 24] },
      { instrument: 'hihat_closed', steps: [0, 4, 8, 12, 16, 20, 24] },
      { instrument: 'hihat_open', steps: [28] },
    ],
  },
  // 速いテンポに、細かく刻むハイハットと808ベース
  trap: {
    label: 'Trap',
    bpm: 140,
    instruments: ['kick', 'snare', 'clap', 'hihat_closed', 'hihat_open', 'bass_808', 'air_horn'],
    hits: [
      { instrument: 'kick', steps: [0, 14, 20] },
      { instrument: 'clap', steps: [16] },
      { instrument: 'hihat_closed', steps: [0, 4, 8, 12, 16, 20, 24, 26, 27, 28, 29, 30, 31] },
      { instrument: 'bass_808', steps: [0, 14], note: 'C2' },
      { instrument: 'bass_808', steps: [20], note: 'A#1' },
      { instrument: 'air_horn', steps: [0], note: 'C5' },
    ],
  },
  // Trap と同じくらいの速さで、スネアは3拍目と、4拍目の手前へずらした位置に置く。
  // キックと808ベースは拍の頭を外して置き、ベースは音の高さを動かす
  drill: {
    label: 'Drill',
    bpm: 142,
    instruments: ['kick', 'snare', 'hihat_closed', 'bass_808'],
    hits: [
      { instrument: 'kick', steps: [0, 10, 22] },
      { instrument: 'snare', steps: [16, 28] },
      { instrument: 'hihat_closed', steps: [0, 4, 6, 12, 16, 20, 22, 26, 30] },
      { instrument: 'bass_808', steps: [0], note: 'C2' },
      { instrument: 'bass_808', steps: [10], note: 'D#2' },
      { instrument: 'bass_808', steps: [22], note: 'G1' },
    ],
  },
  // レゲエのワンドロップ。1拍目を空け、3拍目だけにキックとスネアを一緒に置く。ハイハットは跳ねた8分
  reggae: {
    label: 'Reggae',
    bpm: 76,
    instruments: ['kick', 'snare', 'hihat_closed', 'hihat_open'],
    hits: [
      { instrument: 'kick', steps: [16] },
      { instrument: 'snare', steps: [16] },
      { instrument: 'hihat_closed', steps: [0, 5, 8, 13, 16, 21, 24] },
      { instrument: 'hihat_open', steps: [29] },
    ],
  },
  // 4つ打ちのキックに、3+3+2 の位置で鳴らすスネア（デンボウ）
  dancehall: {
    label: 'Dancehall',
    bpm: 100,
    instruments: ['kick', 'snare', 'clap', 'hihat_closed'],
    hits: [
      { instrument: 'kick', steps: [0, 8, 16, 24] },
      { instrument: 'snare', steps: [6, 12, 22, 28] },
      { instrument: 'clap', steps: [12, 28] },
      { instrument: 'hihat_closed', steps: [0, 4, 8, 12, 16, 20, 24, 28] },
    ],
  },
}

export const GENRE_IDS = Object.keys(GENRES) as BeatGenre[]

// 新しいビートの名前と、名前が空のまま保存するときの名前。呼ぶ側が今の言語にして渡す
export const NEW_BEAT_NAME: Localized = { en: 'New beat', ja: '新しいビート' }
export const UNTITLED_BEAT_NAME: Localized = { en: 'Untitled beat', ja: '名前のないビート' }

// Track の名前を英語のままにするとき（言語を選べないところ）に使う
const ENGLISH: Translate = (text) => text.en

// 開いたときのビート。すぐに鳴らして試せるよう、選んだジャンルの1小節を打ち込んでおく。name はビートの名前。
// 行は既定の分け方で Track に振り分ける。translate は Track の名前を今の言語にする関数
export function defaultPattern(name: string, genre: BeatGenre = 'trap', translate: Translate = ENGLISH): BeatPattern {
  const info = GENRES[genre]
  // Track はこのあと振り分けるので、まだ決めない
  const rows = info.instruments.map((instrument) => newRow(instrument, 1, ''))
  for (const hit of info.hits) {
    const row = rows.find((r) => r.instrument === hit.instrument)!
    for (const step of hit.steps) row.steps[step] = { note: hit.note ?? null }
  }
  return { name, bpm: info.bpm, bars: 1, genre, ...assignTracks(rows, translate) }
}

// 保存してあるビートを、画面で扱う形にする。Track はまだ保存しないので、既定の分け方で振り分ける
export function fromInput(input: BeatInput, translate: Translate = ENGLISH): BeatPattern {
  const rows = input.tracks.map((row) => ({ ...row, key: newKey('row'), steps: row.steps.map((s) => (s ? { ...s } : null)) }))
  return { name: input.name, bpm: input.bpm, bars: input.bars, genre: input.genre, ...assignTracks(rows, translate) }
}

// 保存する形にする（画面だけで使う key・trackId と、まだ保存しない Track を外す）。名前が空なら untitledName にする
export function toInput(pattern: BeatPattern, untitledName: string): BeatInput {
  return {
    name: pattern.name.trim() || untitledName,
    bpm: pattern.bpm,
    bars: pattern.bars,
    genre: pattern.genre,
    tracks: pattern.rows.map(({ instrument, volume, steps }) => ({ instrument, volume, steps })),
  }
}

// 小節の数を変える。増やしたときは、今のパターンをくり返して埋める。減らしたときは後ろを切る
export function resizeSteps(steps: (BeatStep | null)[], bars: number): (BeatStep | null)[] {
  const length = bars * STEPS_PER_BAR
  if (steps.length === 0) return Array.from({ length }, () => null)
  return Array.from({ length }, (_, i) => {
    const step = steps[i % steps.length]
    return step ? { ...step } : null
  })
}

// マスを点ける・消す。音程のある音は、その行で直前に点いているマスと同じ高さで点ける
export function toggleStep(track: BeatTrack, index: number): (BeatStep | null)[] {
  const steps = [...track.steps]
  if (steps[index]) {
    steps[index] = null
  } else {
    steps[index] = { note: isPitched(track.instrument) ? noteBefore(track, index) : null }
  }
  return steps
}

function noteBefore(track: BeatTrack, index: number): string {
  for (let i = index - 1; i >= 0; i -= 1) {
    const note = track.steps[i]?.note
    if (note) return note
  }
  const later = track.steps.find((step) => step?.note)?.note
  return later ?? INSTRUMENTS[track.instrument].defaultNote
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

// 「C2」を MIDI の番号（36）にする。読めなければ null
export function noteToMidi(note: string): number | null {
  const match = /^([A-G]#?)(\d)$/.exec(note)
  if (!match) return null
  return NOTE_NAMES.indexOf(match[1]) + (Number(match[2]) + 1) * 12
}

export function midiToNote(midi: number): string {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`
}

// 高さを半音 semitones だけ動かす。その音で選べる範囲に収める
export function shiftNote(instrument: BeatInstrument, note: string, semitones: number): string {
  const info = INSTRUMENTS[instrument]
  const current = noteToMidi(note) ?? noteToMidi(info.defaultNote)!
  const next = Math.min(noteToMidi(info.highest)!, Math.max(noteToMidi(info.lowest)!, current + semitones))
  return midiToNote(next)
}

// 1マスの長さ（秒）
export function stepSeconds(bpm: number): number {
  return 60 / bpm / STEPS_PER_BEAT
}

// パターン1回ぶんの長さ（秒）
export function patternSeconds(bpm: number, bars: number): number {
  return stepSeconds(bpm) * bars * STEPS_PER_BAR
}

export type ExportLength = { mode: 'repeat'; times: number } | { mode: 'seconds'; seconds: number }

// 書き出す長さ（秒）
export function exportSeconds(length: ExportLength, bpm: number, bars: number): number {
  return length.mode === 'repeat' ? patternSeconds(bpm, bars) * length.times : length.seconds
}

// 書き出す長さのうちに、パターンを何回鳴らすか（最後の1回は途中で切れることがある）
export function exportLoops(length: ExportLength, bpm: number, bars: number): number {
  return Math.ceil(exportSeconds(length, bpm, bars) / patternSeconds(bpm, bars) - 1e-9)
}

// 最後の seconds 秒を絞って、切れ目でプツッと鳴らないようにする（channels を書き換える）
export function fadeOut(channels: Float32Array[], sampleRate: number, seconds: number): void {
  for (const channel of channels) {
    const length = Math.min(channel.length, Math.round(seconds * sampleRate))
    for (let i = 0; i < length; i += 1) channel[channel.length - 1 - i] *= i / length
  }
}

// 音（チャンネルごとの -1〜1 の値）を 16bit の WAV ファイルにする
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const frames = channels[0]?.length ?? 0
  const blockAlign = channels.length * 2
  const buffer = new ArrayBuffer(44 + frames * blockAlign)
  const view = new DataView(buffer)
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + frames * blockAlign, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, channels.length, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, frames * blockAlign, true)
  let offset = 44
  for (let i = 0; i < frames; i += 1) {
    for (const channel of channels) {
      const value = Math.max(-1, Math.min(1, channel[i]))
      view.setInt16(offset, Math.round(value * 32767), true)
      offset += 2
    }
  }
  return buffer
}

// 書き出すファイルの名前。ファイル名に使えない文字は「_」にする
export function exportFileName(name: string, format: 'wav' | 'mp3'): string {
  const base = name.trim().replace(/[\\/:*?"<>|]/g, '_') || 'beat'
  return `${base}.${format}`
}
