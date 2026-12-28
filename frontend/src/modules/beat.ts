import type { BeatClip, BeatGenre, BeatInput, BeatInstrument, BeatRow, BeatStep } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 1拍（4分音符）のマスの数。32分音符の刻み
export const STEPS_PER_BEAT = 8
// 1小節のマスの数（32分音符で32マス）。バックエンドの STEPS_PER_BAR と同じ値
export const STEPS_PER_BAR = STEPS_PER_BEAT * 4
// バックエンドの BeatInput の範囲と同じ値。MAX_ROWS は打ち込みの行（音）の数の上限
export const MAX_BARS = 4
export const MAX_ROWS = 16
// Timeline の Track（Drums・Bass など）とパターンの数の上限
export const MAX_TRACKS = 16
export const MAX_PATTERNS = 32
// 1つの Track に置ける Clip の数の上限
export const MAX_CLIPS_PER_TRACK = 256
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

// 画面で扱う1行（音）。key は v-for と音を鳴らす部品を見分けるためのもので、保存しない
export type RowState = BeatRow & { key: string }

// 打ち込みのパターン。1つのパターンは1つの Track に属し（trackId。画面だけで使う）、
// その Track の上に Clip として置く。Clip は、パターンの行を全部、その Track の音量・ミュート・ソロで鳴らす
export type PatternState = {
  id: string
  name: string
  bars: number
  rows: RowState[]
  trackId: string
}

// Timeline の Track（Drums・Bass など）。Clip を横に並べ、ミュート・ソロ・音量をまとめてかける。
// collapsed は画面だけで使う（パターン編集表示での行の開閉）
export type TrackState = {
  id: string
  name: string
  volume: number
  muted: boolean
  solo: boolean
  collapsed: boolean
  clips: BeatClip[]
}

// 画面で扱うビート全体。パターンを作り、Track の上に Clip として並べる
export type BeatState = {
  name: string
  bpm: number
  genre: BeatGenre | null
  patterns: PatternState[]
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

// パターン・Track・Clip のID（保存にも使う。バックエンドの PART_ID_PATTERN に合う英数字）と、行の key
function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

export function newTrackState(name: string): TrackState {
  return { id: newId('track'), name, volume: 1, muted: false, solo: false, collapsed: false, clips: [] }
}

export function newRow(instrument: BeatInstrument, bars: number): RowState {
  return {
    key: newId('row'),
    instrument,
    volume: INSTRUMENTS[instrument].defaultVolume,
    steps: Array.from({ length: bars * STEPS_PER_BAR }, () => null),
  }
}

export function newPattern(name: string, bars: number, trackId: string, rows: RowState[] = []): PatternState {
  return { id: newId('pattern'), name, bars, rows, trackId }
}

export function newClip(patternId: string, startStep: number, lengthSteps: number): BeatClip {
  return { id: newId('clip'), start_step: startStep, length_steps: lengthSteps, pattern_id: patternId, asset_id: null, offset_seconds: 0 }
}

export function findPattern(beat: BeatState, patternId: string | null): PatternState | undefined {
  return beat.patterns.find((pattern) => pattern.id === patternId)
}

export function findTrack(beat: BeatState, trackId: string | null): TrackState | undefined {
  return beat.tracks.find((track) => track.id === trackId)
}

// その Track に属するパターン（並び順のまま）
export function patternsOf(beat: BeatState, trackId: string): PatternState[] {
  return beat.patterns.filter((pattern) => pattern.trackId === trackId)
}

// Clip の終わり（Timeline の頭からのマスの数）
export function clipEnd(clip: BeatClip): number {
  return clip.start_step + clip.length_steps
}

// Track の最後の Clip の終わり。Clip が無ければ 0
export function trackEnd(track: TrackState): number {
  return Math.max(0, ...track.clips.map(clipEnd))
}

// アレンジ全体の長さ（マスの数）。いちばん後ろの Clip の終わり。バックエンドの BeatInput.length_steps と同じ
export function arrangementSteps(beat: BeatState): number {
  return Math.max(0, ...beat.tracks.map(trackEnd))
}

// パターンを Track の後ろに置く（Clip の長さはパターン1回分）。置けなければ false
export function appendClip(track: TrackState, pattern: PatternState): boolean {
  if (track.clips.length >= MAX_CLIPS_PER_TRACK) return false
  track.clips.push(newClip(pattern.id, trackEnd(track), pattern.bars * STEPS_PER_BAR))
  return true
}

// 行を、音の種類ごとに既定の Track のパターンへ分ける。Track とパターンは使う分だけ、TRACK_KINDS の順に作り、
// どのパターンも、その Track の頭に lengthSteps の長さの Clip で置く。patternName は「Drums」のような名前を付ける関数
function splitByKind(
  rows: RowState[],
  bars: number,
  lengthSteps: number,
  translate: Translate,
): { patterns: PatternState[]; tracks: TrackState[] } {
  const patterns: PatternState[] = []
  const tracks: TrackState[] = []
  for (const kind of TRACK_KIND_IDS) {
    const members = rows.filter((row) => trackKindOf(row.instrument) === kind)
    if (members.length === 0) continue
    const name = translate(TRACK_KINDS[kind].label)
    const track = newTrackState(name)
    const pattern = newPattern(name, bars, track.id, members)
    track.clips.push(newClip(pattern.id, 0, lengthSteps))
    tracks.push(track)
    patterns.push(pattern)
  }
  return { patterns, tracks }
}

// Track の大きさ。ミュートの Track と、どれかの Track がソロのときのソロでない Track は 0
export function trackGain(beat: BeatState, track: TrackState): number {
  const soloing = beat.tracks.some((item) => item.solo)
  return track.muted || (soloing && !track.solo) ? 0 : track.volume
}

// 試しに鳴らす・パッドを叩くときの大きさ。ミュート・ソロにかかわらず鳴らし、Track の音量だけかける
export function auditionGain(track: TrackState | undefined, row: BeatRow): number {
  return row.volume * (track?.volume ?? 1)
}

// Clip を ID で探す。置いてある Track も返す
export function findClip(beat: BeatState, clipId: string | null): { track: TrackState; clip: BeatClip } | undefined {
  for (const track of beat.tracks) {
    const clip = track.clips.find((item) => item.id === clipId)
    if (clip) return { track, clip }
  }
  return undefined
}

// clipId の Clip を start・length に変えたときの、アレンジ全体の長さ（マスの数）
export function arrangementStepsWith(beat: BeatState, clipId: string, start: number, length: number): number {
  let end = start + length
  for (const track of beat.tracks) {
    for (const clip of track.clips) if (clip.id !== clipId) end = Math.max(end, clipEnd(clip))
  }
  return end
}

// アレンジの長さ（マスの数）が上限（MAX_EXPORT_SECONDS 秒。保存できる長さ）を超えるか
export function exceedsLength(beat: BeatState, steps: number): boolean {
  return steps * stepSeconds(beat.bpm) > MAX_EXPORT_SECONDS + 1e-9
}

// Clip の複製。もとの Clip のすぐ後ろに、同じ長さで置く
export function copyClip(clip: BeatClip): BeatClip {
  return { ...clip, id: newId('clip'), start_step: clipEnd(clip) }
}

// 音声の Clip を置く。音声の長さ（秒）が入るマスの数で、Track の後ろに置く
export function newAudioClip(assetId: string, startStep: number, lengthSteps: number): BeatClip {
  return { id: newId('clip'), start_step: startStep, length_steps: lengthSteps, pattern_id: null, asset_id: assetId, offset_seconds: 0 }
}

// Clip の帯に描く、中のマスを縮めた絵の点。Clip の頭からのマスの位置（パターンを繰り返した分も含む）と、行の番号
export function clipDots(pattern: PatternState, lengthSteps: number): { step: number; row: number }[] {
  const length = pattern.bars * STEPS_PER_BAR
  const dots: { step: number; row: number }[] = []
  pattern.rows.forEach((row, rowIndex) => {
    row.steps.forEach((step, index) => {
      if (!step) return
      for (let start = 0; start + index < lengthSteps; start += length) dots.push({ step: start + index, row: rowIndex })
    })
  })
  return dots
}

// ---- 再生・書き出しの範囲

// Timeline で選んだ範囲。start は Timeline の頭からのマス、length はマスの数
export type StepRange = { start: number; length: number }

// アレンジ（全体か範囲）を、1つの Track だけで鳴らすとき、その Track の ID。その Track はミュート・ソロにかかわらず鳴らす
type TrackOnly = { trackId?: string | null }

// 何を鳴らすか。アレンジ全体（Clip の並び）か、1つのパターンだけを繰り返すか、アレンジの中の選んだ範囲だけを繰り返すか
export type PlayScope =
  | ({ kind: 'arrangement' } & TrackOnly)
  | { kind: 'pattern'; patternId: string }
  | ({ kind: 'range' } & StepRange & TrackOnly)

// その Track を鳴らすときの大きさ。1つの Track だけで鳴らすなら、ミュート・ソロにかかわらず Track の音量。ほかの Track は 0
function scopeTrackGain(beat: BeatState, scope: PlayScope, track: TrackState): number {
  if (scope.kind === 'pattern' || !scope.trackId) return trackGain(beat, track)
  return track.id === scope.trackId ? track.volume : 0
}

// 1回分の長さ（マスの数）。アレンジに Clip が無ければ、1小節の無音
export function scopeSteps(beat: BeatState, scope: PlayScope): number {
  if (scope.kind === 'pattern') return (findPattern(beat, scope.patternId)?.bars ?? 1) * STEPS_PER_BAR
  if (scope.kind === 'range') return scope.length
  return arrangementSteps(beat) || STEPS_PER_BAR
}

// 1回分の頭が、Timeline の頭から何マス目か（範囲なら範囲の頭。ほかは0）
export function scopeStart(scope: PlayScope): number {
  return scope.kind === 'range' ? scope.start : 0
}

// Timeline の頭からのマス（Playhead を置いた位置）を、1回分の中のマスにする。範囲の外なら範囲の頭
export function stepInScope(beat: BeatState, scope: PlayScope, step: number): number {
  if (scope.kind === 'range') return step >= scope.start && step < scope.start + scope.length ? step - scope.start : 0
  return step % scopeSteps(beat, scope)
}

// 目盛りでドラッグした2つの位置（Timeline の頭からのマス）を、grid マスの区切り（1小節なら32）にそろえた範囲にする。
// 押した位置の区切りから、離した位置の区切りまでを含む（同じ区切りの中なら、その1区切り）
export function snapRange(from: number, to: number, grid: number): StepRange {
  const low = Math.max(0, Math.min(from, to))
  const high = Math.max(0, Math.max(from, to))
  const start = Math.floor(low / grid) * grid
  const end = (Math.floor(high / grid) + 1) * grid
  return { start, length: end - start }
}

export type Hit = { row: RowState; note: BeatStep; gain: number }

// 1回分の中の step マス目で鳴らす音。ミュート・ソロで鳴らさない行は入れない
export function hitsAt(beat: BeatState, scope: PlayScope, step: number): Hit[] {
  const hits: Hit[] = []
  // trackGain は Track の大きさ（ミュート・ソロを含む）。行の大きさは、行の音量×Track の大きさ
  const add = (pattern: PatternState, index: number, trackGain: number) => {
    for (const row of pattern.rows) {
      const note = row.steps[index]
      const gain = row.volume * trackGain
      if (note && gain > 0) hits.push({ row, note, gain })
    }
  }
  if (scope.kind === 'pattern') {
    const pattern = findPattern(beat, scope.patternId)
    const track = findTrack(beat, pattern?.trackId ?? null)
    if (pattern) add(pattern, step % (pattern.bars * STEPS_PER_BAR), track ? trackGain(beat, track) : 1)
    return hits
  }
  // 範囲なら、アレンジの中の範囲の頭からのマス
  step += scopeStart(scope)
  for (const track of beat.tracks) {
    const gain = scopeTrackGain(beat, scope, track)
    if (gain <= 0) continue
    for (const clip of track.clips) {
      if (step < clip.start_step || step >= clipEnd(clip)) continue
      const pattern = findPattern(beat, clip.pattern_id)
      // パターンより長い Clip は、パターンを繰り返す
      if (pattern) add(pattern, (step - clip.start_step) % (pattern.bars * STEPS_PER_BAR), gain)
    }
  }
  return hits
}

// 鳴らし始める音声の Clip。offset は音声の何秒目から、seconds は何秒鳴らすか
export type AudioStart = { clip: BeatClip; assetId: string; gain: number; offset: number; seconds: number }

// アレンジ全体を鳴らすときに、step マス目で鳴らし始める音声の Clip。ふだんは、そのマスで始まる Clip だけ。
// resume なら（そのマスから鳴らし始めたとき）、そのマスにかかっている Clip を、途中から鳴らす。
// パターンだけを鳴らすときと、ミュート・ソロで鳴らさない Track の Clip は入れない。
// 範囲を鳴らすときは、範囲の頭（step が0）でも、かかっている Clip を途中から鳴らし、範囲の終わりで止める
export function audioStartsAt(beat: BeatState, scope: PlayScope, step: number, resume: boolean): AudioStart[] {
  if (scope.kind === 'pattern') return []
  if (step === 0 && scope.kind === 'range') resume = true
  const until = scope.kind === 'range' ? scope.start + scope.length : Infinity
  step += scopeStart(scope)
  const seconds = stepSeconds(beat.bpm)
  const starts: AudioStart[] = []
  for (const track of beat.tracks) {
    const gain = scopeTrackGain(beat, scope, track)
    if (gain <= 0) continue
    for (const clip of track.clips) {
      if (clip.asset_id === null) continue
      const inside = step >= clip.start_step && step < clipEnd(clip)
      if (!(step === clip.start_step || (resume && inside))) continue
      starts.push({
        clip,
        assetId: clip.asset_id,
        gain,
        offset: clip.offset_seconds + (step - clip.start_step) * seconds,
        seconds: (Math.min(clipEnd(clip), until) - step) * seconds,
      })
    }
  }
  return starts
}

// 音声の長さ（秒）を、それを入れるのに要るマスの数にする（切り上げ）
export function secondsToSteps(seconds: number, bpm: number): number {
  return Math.max(1, Math.ceil(seconds / stepSeconds(bpm) - 1e-9))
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

// ジャンルの見本や新しいビートで、パターンを置く Clip の長さ（小節）。パターンを繰り返して鳴らす
export const DEFAULT_CLIP_BARS = 4

// 開いたときのビート。すぐに鳴らして試せるよう、選んだジャンルの1小節を打ち込んでおく。name はビートの名前。
// 行は音の種類ごとに Drums・Bass などのパターンに分け、それぞれの Track の頭に4小節の Clip で置く。
// translate は Track とパターンの名前を今の言語にする関数
export function defaultBeat(name: string, genre: BeatGenre = 'trap', translate: Translate = ENGLISH): BeatState {
  const info = GENRES[genre]
  const rows = info.instruments.map((instrument) => newRow(instrument, 1))
  for (const hit of info.hits) {
    const row = rows.find((r) => r.instrument === hit.instrument)!
    for (const step of hit.steps) row.steps[step] = { note: hit.note ?? null }
  }
  return { name, bpm: info.bpm, genre, ...splitByKind(rows, 1, DEFAULT_CLIP_BARS * STEPS_PER_BAR, translate) }
}

// 保存してあるビートを、画面で扱う形にする。パターンの Track は、そのパターンの Clip を置いた Track
// （どこにも置いていなければ、最初の Track）
export function fromInput(input: BeatInput): BeatState {
  const tracks: TrackState[] = input.tracks.map((track) => ({
    id: track.id,
    name: track.name,
    volume: track.volume,
    muted: track.muted,
    solo: track.solo,
    collapsed: false,
    clips: track.clips.map((clip) => ({ ...clip })),
  }))
  const homeOf = (patternId: string) =>
    tracks.find((track) => track.clips.some((clip) => clip.pattern_id === patternId))?.id ?? tracks[0]?.id ?? ''
  const patterns: PatternState[] = input.patterns.map((pattern) => ({
    id: pattern.id,
    name: pattern.name,
    bars: pattern.bars,
    trackId: homeOf(pattern.id),
    rows: pattern.rows.map((row) => ({
      ...row,
      key: newId('row'),
      steps: row.steps.map((step) => (step ? { ...step } : null)),
    })),
  }))
  return { name: input.name, bpm: input.bpm, genre: input.genre, patterns, tracks }
}

// 保存する形にする（画面だけで使う key・trackId・collapsed を外す）。名前が空なら untitledName にする
export function toInput(beat: BeatState, untitledName: string): BeatInput {
  return {
    name: beat.name.trim() || untitledName,
    bpm: beat.bpm,
    genre: beat.genre,
    patterns: beat.patterns.map(({ id, name, bars, rows }) => ({
      id,
      name,
      bars,
      rows: rows.map(({ instrument, volume, steps }) => ({ instrument, volume, steps })),
    })),
    tracks: beat.tracks.map(({ id, name, volume, muted, solo, clips }) => ({
      id,
      name,
      volume,
      muted,
      solo,
      clips: clips.map((clip) => ({ ...clip })),
    })),
  }
}

// パターンの名前の候補。「Drums 2」のように、同じ名前が無い番号を付ける
export function nextPatternName(beat: BeatState, base: string): string {
  const names = new Set(beat.patterns.map((pattern) => pattern.name))
  if (!names.has(base)) return base
  for (let number = 2; ; number += 1) {
    const name = `${base} ${number}`
    if (!names.has(name)) return name
  }
}

// パターンを複製する（行も複製する）。名前は「〜 2」のようにする
export function copyPattern(beat: BeatState, source: PatternState): PatternState {
  const rows = source.rows.map((row) => ({ ...row, key: newId('row'), steps: row.steps.map((step) => (step ? { ...step } : null)) }))
  return newPattern(nextPatternName(beat, source.name), source.bars, source.trackId, rows)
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
export function toggleStep(track: BeatRow, index: number): (BeatStep | null)[] {
  const steps = [...track.steps]
  if (steps[index]) {
    steps[index] = null
  } else {
    steps[index] = { note: isPitched(track.instrument) ? noteBefore(track, index) : null }
  }
  return steps
}

function noteBefore(track: BeatRow, index: number): string {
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

// 書き出す長さ（秒）。loopSeconds は1回分（パターン1回か、アレンジ全体）の長さ
export function exportSeconds(length: ExportLength, loopSeconds: number): number {
  return length.mode === 'repeat' ? loopSeconds * length.times : length.seconds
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
export function exportFileName(name: string, format: 'wav' | 'mp3', suffix = ''): string {
  const base = name.trim().replace(/[\\/:*?"<>|]/g, '_') || 'beat'
  return `${base}${suffix}.${format}`
}

// 範囲の頭と終わりの小節（小節の区切りでなければ「小節.拍」）。終わりは、範囲に含まれる最後の小節（拍）
function rangeBounds(range: StepRange): { first: string; last: string; wholeBars: boolean } {
  const wholeBars = range.start % STEPS_PER_BAR === 0 && range.length % STEPS_PER_BAR === 0
  const label = (step: number) => {
    const bar = Math.floor(step / STEPS_PER_BAR) + 1
    return wholeBars ? `${bar}` : `${bar}.${Math.floor((step % STEPS_PER_BAR) / STEPS_PER_BEAT) + 1}`
  }
  const lastStep = range.start + range.length - (wholeBars ? STEPS_PER_BAR : STEPS_PER_BEAT)
  return { first: label(range.start), last: label(lastStep), wholeBars }
}

// 範囲の書き出しのファイル名に足すもの。「 bar 3」「 bars 3-4」、小節の途中で区切ったときは「 3.2-4.1」
export function rangeFileSuffix(range: StepRange): string {
  const { first, last, wholeBars } = rangeBounds(range)
  if (!wholeBars) return first === last ? ` ${first}` : ` ${first}-${last}`
  return first === last ? ` bar ${first}` : ` bars ${first}-${last}`
}

// 画面に出す範囲の名前。「3小節目」「3〜4小節目」、小節の途中で区切ったときは「3.2〜4.1拍」
export function rangeLabel(range: StepRange): Localized {
  const { first, last, wholeBars } = rangeBounds(range)
  if (!wholeBars) {
    return first === last ? { en: `beat ${first}`, ja: `${first}拍` } : { en: `beats ${first}–${last}`, ja: `${first}〜${last}拍` }
  }
  return first === last ? { en: `bar ${first}`, ja: `${first}小節目` } : { en: `bars ${first}–${last}`, ja: `${first}〜${last}小節目` }
}
