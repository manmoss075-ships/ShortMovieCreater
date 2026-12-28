import { computed, ref, watch } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import {
  appendClip,
  arrangementStepsWith,
  copyClip,
  exceedsLength,
  findClip,
  newAudioClip,
  secondsToSteps,
  trackEnd,
  arrangementSteps,
  copyPattern,
  defaultBeat,
  exportFileName,
  exportSeconds,
  findPattern,
  findTrack,
  fromInput,
  INSTRUMENTS,
  isPitched,
  MAX_BPM,
  MAX_CLIPS_PER_TRACK,
  MAX_EXPORT_SECONDS,
  MAX_PATTERNS,
  MAX_ROWS,
  MAX_TRACKS,
  MIN_BPM,
  NEW_BEAT_NAME,
  newPattern,
  newRow,
  newTrackState,
  nextPatternName,
  nextVariant,
  resizeSteps,
  rangeFileSuffix,
  rangeLabel,
  scopeStart,
  scopeSteps,
  stepInScope,
  shiftNote,
  STEPS_PER_BAR,
  stepSeconds,
  toggleStep,
  toInput,
  TRACK_KINDS,
  UNTITLED_BEAT_NAME,
  type BeatState,
  type ExportLength,
  type PlayScope,
  type StepRange,
} from '../modules/beat.ts'
import { type BeatDraft, parseBeatDraft, serializeBeatDraft } from '../modules/beatDraft.ts'
import { deletedMessage } from '../modules/undo.ts'
import type { Asset, Beat, BeatClip, BeatGenre, BeatInstrument, BeatSummary } from '../types/api.ts'
import { loadAudioBuffer, useBeatAudio } from './useBeatAudio.ts'
import { type DraftFormat, keepDraft } from './useDraft.ts'
import { useLocale } from './useLocale.ts'
import { useUndoNotice } from './useUndoNotice.ts'

// ブラウザーに残す、保存していないビート
const BEAT_DRAFT: DraftFormat<BeatDraft> = { key: 'beat-draft', parse: parseBeatDraft, serialize: serializeBeatDraft }

export type ExportFormat = 'wav' | 'mp3'

// 編集画面の表示。アレンジ表示（Track の上に Clip を並べる）か、パターン編集表示（1つのパターンを打ち込む）
export type BeatView = 'arrangement' | 'pattern'

// 「ビートを作る」の画面の状態。打ち込み・パターンとアレンジ・再生・保存・書き出し
export function useBeatMaker() {
  const { t, locale } = useLocale()
  const { show, restoreItem, oneByOne } = useUndoNotice()
  // 保存する形。名前が空なら、今の言語の「名前のないビート」にする
  const content = (value: BeatState) => toInput(value, t(UNTITLED_BEAT_NAME))
  const beat = ref<BeatState>(defaultBeat(t(NEW_BEAT_NAME), undefined, t))
  // 開いているビートのID。まだ保存していなければ null
  const beatId = ref<string | null>(null)
  // 最後に保存した（開いた）ときの中身。変更があるか（保存が要るか）を見分けるのに使う
  const savedContent = ref(JSON.stringify(content(beat.value)))
  const contentText = computed(() => JSON.stringify(content(beat.value)))
  const dirty = computed(() => contentText.value !== savedContent.value)
  // 保存していないが、書きかけとして残さなくてよい中身（選んだジャンルの見本のままなど）。無ければ空
  const plainContent = ref('')

  const view = ref<BeatView>('arrangement')
  // 選んでいる（パターン編集表示で打ち込む）パターンのID
  const editingId = ref<string | null>(beat.value.patterns[0]?.id ?? null)
  const editing = computed(() => findPattern(beat.value, editingId.value) ?? null)
  const editingTrack = computed(() => findTrack(beat.value, editing.value?.trackId ?? null) ?? null)
  // アレンジ表示で、目盛りをドラッグして選んだ範囲。選んでいなければ null
  const selection = ref<StepRange | null>(null)
  // アレンジ表示で、1つの Track だけを鳴らしているとき、その Track の ID。全部の Track を鳴らしているか、止まっていれば null
  const playingTrackId = ref<string | null>(null)
  // 再生・書き出しで鳴らすもの。パターン編集表示なら編集中のパターンを繰り返し、アレンジ表示なら
  // 範囲を選んでいればその範囲、選んでいなければアレンジ全体
  const scope = computed<PlayScope>(() => {
    if (view.value === 'pattern' && editing.value) return { kind: 'pattern', patternId: editing.value.id }
    const trackId = playingTrackId.value
    if (view.value === 'arrangement' && selection.value) return { kind: 'range', ...selection.value, trackId }
    return { kind: 'arrangement', trackId }
  })
  const lengthSteps = computed(() => arrangementSteps(beat.value))

  // Playhead。止まっているときに置いた位置（鳴らし始める位置）
  const cursorStep = ref(0)
  // 選んでいる Clip（アレンジ表示）
  const selectedClipId = ref<string | null>(null)
  // 保存してある音声の素材（Audio Clip の名前に使う）と、読み終えたか。素材の長さ（秒）は、読んだものから覚える
  const audioAssets = ref<Asset[]>([])
  const assetsLoaded = ref(false)
  const audioSeconds = ref<Record<string, number>>({})
  // 素材が消えた（一覧に無い）音声の Clip
  const missingClipIds = computed(() =>
    assetsLoaded.value
      ? beat.value.tracks.flatMap((track) =>
          track.clips.flatMap((clip) =>
            clip.asset_id !== null && !audioAssets.value.some((asset) => asset.id === clip.asset_id) ? [clip.id] : [],
          ),
        )
      : [],
  )

  const beats = ref<BeatSummary[]>([])
  const saving = ref(false)
  const exporting = ref(false)
  const error = ref('')
  const notice = ref('')

  const exportMode = ref<ExportLength['mode']>('repeat')
  const repeatTimes = ref(8)
  const exportSecondsChoice = ref(30)
  const format = ref<ExportFormat>('wav')
  // 書き出したものを、ダウンロードするか・音声の素材として保存するか（両方も選べる）
  const exportDownload = ref(true)
  const exportSaveAsset = ref(false)
  // 再生中にパッドを叩いたら、そのタイミングのマスに打ち込むか
  const recording = ref(false)

  const audio = useBeatAudio(
    () => beat.value,
    () => scope.value,
  )
  // 止まったら（どこで止めても）、1つの Track だけを鳴らすのをやめる
  watch(audio.playing, (playing) => {
    if (!playing) playingTrackId.value = null
  })

  // Playhead の位置（マス）。鳴っていれば鳴っているマス、止まっていれば次に鳴らし始めるマス
  // 範囲を鳴らしているときは、範囲の中のマスを Timeline の頭からのマスに直す
  const playheadStep = computed(() => {
    const start = scopeStart(scope.value)
    if (audio.playing.value && audio.currentStep.value >= 0) return start + audio.currentStep.value
    return start + stepInScope(beat.value, scope.value, cursorStep.value)
  })

  // 既定の名前（「新しいビート」、Drums・ドラム など）の言語を、今の言語にそろえる。
  // まだ保存していない新しいビートを、何も変えていないあいだだけ（画面を開いた直後は、保存してある表示言語を読み終える前の言語で名前を付けているため）
  watch(locale, () => {
    if (beatId.value !== null || dirty.value) return
    const translate = (name: string) => {
      const label = [NEW_BEAT_NAME, ...Object.values(TRACK_KINDS).map((kind) => kind.label)].find(
        (item) => name === item.en || name === item.ja,
      )
      return label ? t(label) : name
    }
    beat.value.name = translate(beat.value.name)
    for (const track of beat.value.tracks) track.name = translate(track.name)
    for (const pattern of beat.value.patterns) pattern.name = translate(pattern.name)
    savedContent.value = JSON.stringify(content(beat.value))
  })

  watch(
    () => beat.value.bpm,
    (bpm) => audio.setBpm(bpm),
  )
  // 消した行の音の部品を片付ける
  const rowKeys = () => beat.value.patterns.flatMap((pattern) => pattern.rows.map((row) => row.key))
  watch(
    () => rowKeys().join(','),
    () => audio.prune(new Set(rowKeys())),
  )
  // 選んでいるパターンが無くなったら（消した・別のビートを開いた）、最初のパターンを選ぶ
  watch(
    () => beat.value.patterns.map((pattern) => pattern.id).join(','),
    () => {
      if (!editing.value) editingId.value = beat.value.patterns[0]?.id ?? null
      if (!editing.value && view.value === 'pattern') view.value = 'arrangement'
    },
  )

  const exportLength = computed<ExportLength>(() =>
    exportMode.value === 'repeat'
      ? { mode: 'repeat', times: Math.max(1, Math.round(repeatTimes.value) || 1) }
      : { mode: 'seconds', seconds: exportSecondsChoice.value },
  )
  // 1回分（パターン1回か、アレンジ全体）の長さ（秒）
  const loopSeconds = computed(() => scopeSteps(beat.value, scope.value) * stepSeconds(beat.value.bpm))
  const exportDuration = computed(() => exportSeconds(exportLength.value, loopSeconds.value))
  const exportProblem = computed(() => {
    if (exportDuration.value > MAX_EXPORT_SECONDS) {
      return t({
        en: `You can export up to ${MAX_EXPORT_SECONDS} seconds. Reduce the number of repeats.`,
        ja: `書き出せるのは${MAX_EXPORT_SECONDS}秒までです。くり返す回数を減らしてください。`,
      })
    }
    if (!exportDownload.value && !exportSaveAsset.value) {
      return t({ en: 'Choose download, save as an asset, or both.', ja: 'ダウンロードか素材に保存の、少なくとも一方を選んでください。' })
    }
    return ''
  })

  function clearMessages() {
    error.value = ''
    notice.value = ''
  }

  // テンポは整数で、決められた範囲に収める
  function setBpm(value: number) {
    if (!Number.isFinite(value)) return
    beat.value.bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value)))
  }

  // 編集中のパターンの小節の数を変える。置いてある Clip の長さはそのまま（パターンを繰り返して鳴らす）
  function setBars(bars: number) {
    const pattern = editing.value
    if (!pattern) return
    pattern.bars = bars
    for (const row of pattern.rows) row.steps = resizeSteps(row.steps, bars)
  }

  // ---- 表示とパターン

  function showArrangement() {
    view.value = 'arrangement'
  }

  // パターンを選び、パターン編集表示にする
  function editPattern(patternId: string) {
    if (!findPattern(beat.value, patternId)) return
    editingId.value = patternId
    view.value = 'pattern'
    const track = editingTrack.value
    if (track) track.collapsed = false
  }

  // アレンジの長さが上限を超えないか。超えるなら、理由を出して false
  function fitsLength(extraSteps: number): boolean {
    const seconds = (lengthSteps.value + extraSteps) * stepSeconds(beat.value.bpm)
    if (seconds <= MAX_EXPORT_SECONDS) return true
    error.value = t({
      en: `The arrangement can be up to ${MAX_EXPORT_SECONDS} seconds long.`,
      ja: `アレンジの長さは${MAX_EXPORT_SECONDS}秒までです。`,
    })
    return false
  }

  // パターンを、その Track の後ろに Clip として置く
  function placePattern(patternId: string) {
    clearMessages()
    const pattern = findPattern(beat.value, patternId)
    const track = findTrack(beat.value, pattern?.trackId ?? null)
    if (!pattern || !track) return
    const end = Math.max(0, ...track.clips.map((clip) => clip.start_step + clip.length_steps))
    if (!fitsLength(Math.max(0, end + pattern.bars * STEPS_PER_BAR - lengthSteps.value))) return
    if (!appendClip(track, pattern)) {
      error.value = t({ en: 'This track has too many clips.', ja: 'この Track に置ける Clip の数を超えています。' })
    }
  }

  // trackId の Track に、空のパターン（1小節）を作って Track の後ろに置き、編集する
  function addPattern(trackId: string) {
    clearMessages()
    const track = findTrack(beat.value, trackId)
    if (!track || beat.value.patterns.length >= MAX_PATTERNS) return
    const pattern = newPattern(nextPatternName(beat.value, track.name), 1, track.id)
    beat.value.patterns.push(pattern)
    placePattern(pattern.id)
    editPattern(pattern.id)
  }

  // パターンを複製し、同じ Track の後ろに置いて編集する
  function duplicatePattern(patternId: string) {
    clearMessages()
    const source = findPattern(beat.value, patternId)
    if (!source || beat.value.patterns.length >= MAX_PATTERNS) return
    const copy = copyPattern(beat.value, source)
    beat.value.patterns.splice(beat.value.patterns.indexOf(source) + 1, 0, copy)
    placePattern(copy.id)
    editPattern(copy.id)
  }

  // パターンの名前を変える。空にしたら、前の名前のまま
  function renamePattern(patternId: string, name: string) {
    const pattern = findPattern(beat.value, patternId)
    if (pattern && name.trim()) pattern.name = name.trim().slice(0, 100)
  }

  // パターンを消す。そのパターンを置いた Clip も消す
  function removePattern(patternId: string) {
    beat.value.patterns = beat.value.patterns.filter((pattern) => pattern.id !== patternId)
    for (const track of beat.value.tracks) track.clips = track.clips.filter((clip) => clip.pattern_id !== patternId)
  }

  // ---- 行（編集中のパターンの音）

  // 編集中のパターンに、音の行を足す
  function addRow(instrument: BeatInstrument) {
    const pattern = editing.value
    if (!pattern || pattern.rows.length >= MAX_ROWS) return
    pattern.rows.push(newRow(instrument, pattern.bars))
    if (editingTrack.value) editingTrack.value.collapsed = false
  }

  // 行の音を、同じ仲間の次（direction が 1）か前（-1）の種類に替える。打ち込みと音量はそのまま。
  // 止まっていれば、替えた音をすぐ鳴らして聴き比べられるようにする
  function switchVariant(rowIndex: number, direction: 1 | -1) {
    const row = editing.value?.rows[rowIndex]
    if (!row) return
    const next = nextVariant(row.instrument, direction)
    if (next === row.instrument) return
    row.instrument = next
    if (!audio.playing.value) void audition(rowIndex)
  }

  function removeRow(index: number) {
    editing.value?.rows.splice(index, 1)
  }

  // ---- Track

  // Track を後ろに足す。name が空なら「Track 3」のような名前にする
  function addTrack(name = '') {
    if (beat.value.tracks.length >= MAX_TRACKS) return
    const fallback = t({ en: `Track ${beat.value.tracks.length + 1}`, ja: `トラック${beat.value.tracks.length + 1}` })
    beat.value.tracks.push(newTrackState(name.trim() || fallback))
  }

  // Track を消す。Track のパターンと、そのパターンを置いた Clip も一緒に消す
  function removeTrack(trackId: string) {
    const removed = new Set(beat.value.patterns.filter((pattern) => pattern.trackId === trackId).map((pattern) => pattern.id))
    beat.value.tracks = beat.value.tracks.filter((track) => track.id !== trackId)
    beat.value.patterns = beat.value.patterns.filter((pattern) => !removed.has(pattern.id))
    for (const track of beat.value.tracks) {
      track.clips = track.clips.filter((clip) => clip.pattern_id === null || !removed.has(clip.pattern_id))
    }
  }

  // Track の名前を変える。空にしたら、前の名前に戻す
  function renameTrack(trackId: string, name: string) {
    const track = findTrack(beat.value, trackId)
    if (track && name.trim()) track.name = name.trim().slice(0, 100)
  }

  // ---- 打ち込み

  function toggle(rowIndex: number, stepIndex: number) {
    const row = editing.value?.rows[rowIndex]
    if (!row) return
    row.steps = toggleStep(row, stepIndex)
    const step = row.steps[stepIndex]
    // 点けたときは、止まっていれば音を試しに鳴らす
    if (step && !audio.playing.value) void audition(rowIndex, stepIndex)
  }

  // 点いているマスの高さを半音 semitones だけ動かす
  function shiftPitch(rowIndex: number, stepIndex: number, semitones: number) {
    const row = editing.value?.rows[rowIndex]
    const step = row?.steps[stepIndex]
    if (!row || !step || !isPitched(row.instrument)) return
    const note = shiftNote(row.instrument, step.note ?? '', semitones)
    if (note === step.note) return
    row.steps[stepIndex] = { note }
    if (!audio.playing.value) void audition(rowIndex, stepIndex)
  }

  // 編集中のパターンの行の音を試しに鳴らす。stepIndex を省くと、その音の基本の高さで鳴らす
  async function audition(rowIndex: number, stepIndex?: number) {
    const row = editing.value?.rows[rowIndex]
    if (!row) return
    const step = (stepIndex === undefined ? null : row.steps[stepIndex]) ?? { note: null }
    try {
      await audio.audition(row, step)
    } catch {
      error.value = t({ en: 'Could not load the sounds. Reload the page.', ja: '音を読み込めませんでした。画面を読み込み直してください。' })
    }
  }

  // 行のパッドを叩く。音をすぐ鳴らし、パターン編集表示で記録中・再生中なら、いちばん近いマスに打ち込む（点いていれば、そのまま）
  async function hitPad(rowIndex: number) {
    const row = editing.value?.rows[rowIndex]
    if (!row) return
    const note = isPitched(row.instrument) ? INSTRUMENTS[row.instrument].defaultNote : null
    try {
      const step = await audio.hit(row, { note })
      if (recording.value && view.value === 'pattern' && step >= 0 && !row.steps[step]) row.steps = toggleStep(row, step)
    } catch {
      error.value = t({ en: 'Could not load the sounds. Reload the page.', ja: '音を読み込めませんでした。画面を読み込み直してください。' })
    }
  }

  async function startPlaying(from: number) {
    try {
      await audio.play(from)
    } catch {
      error.value = t({ en: 'Could not load the sounds. Reload the page.', ja: '音を読み込めませんでした。画面を読み込み直してください。' })
    }
  }

  // Playhead の位置から鳴らす。鳴っていれば止める（Playhead は止めた位置に残す）
  async function togglePlay() {
    if (audio.playing.value) {
      // 止めた位置に Playhead を残し、次はそこから鳴らす
      cursorStep.value = playheadStep.value
      audio.stop()
      return
    }
    playingTrackId.value = null
    await startPlaying(stepInScope(beat.value, scope.value, cursorStep.value))
  }

  // Track の ▶ を押したとき。その Track だけを Playhead の位置から鳴らす（鳴っていれば、今の位置から鳴らし直す）。
  // その Track だけを鳴らしている最中なら止める（Playhead は止めた位置に残す）
  async function toggleTrackPlay(trackId: string) {
    if (audio.playing.value) {
      cursorStep.value = playheadStep.value
      if (playingTrackId.value === trackId) {
        audio.stop()
        return
      }
    }
    playingTrackId.value = trackId
    await startPlaying(stepInScope(beat.value, scope.value, cursorStep.value))
  }

  // Playhead をそのマスに置く。鳴っていれば、そこから鳴らし直す（範囲を選んでいて、その外なら範囲の頭から）
  async function seek(step: number) {
    cursorStep.value = Math.max(0, Math.round(step))
    if (audio.playing.value) await startPlaying(stepInScope(beat.value, scope.value, cursorStep.value))
  }

  // 範囲を選ぶ（null なら選ぶのをやめる）。Playhead は範囲の頭に置き、鳴っていればそこから鳴らし直す
  async function selectRange(range: StepRange | null) {
    selection.value = range && range.length > 0 ? range : null
    if (selection.value) cursorStep.value = selection.value.start
    if (audio.playing.value) await startPlaying(stepInScope(beat.value, scope.value, cursorStep.value))
  }

  // ---- Clip（アレンジ表示で、選ぶ・動かす・長さを変える・複製・消す）

  // 変えたあとのアレンジの長さが上限を超えるなら、理由を出して false
  function fitsAfter(steps: number): boolean {
    if (!exceedsLength(beat.value, steps)) return true
    error.value = t({
      en: `The arrangement can be up to ${MAX_EXPORT_SECONDS} seconds long. Shorten or move the clip.`,
      ja: `アレンジの長さは${MAX_EXPORT_SECONDS}秒までです。Clip を短くするか、前に動かしてください。`,
    })
    return false
  }

  function selectClip(clipId: string | null) {
    selectedClipId.value = clipId
  }

  // Clip を start のマスへ、trackId の Track に動かす。パターンの Clip は別の Track へは動かさない（1パターン＝1 Track）。
  // copy なら、もとの Clip は残して複製を置く。動かした（置いた）Clip を選ぶ
  function moveClip(clipId: string, trackId: string, start: number, copy = false) {
    clearMessages()
    const found = findClip(beat.value, clipId)
    if (!found) return
    const target = found.clip.pattern_id === null ? (findTrack(beat.value, trackId) ?? found.track) : found.track
    const startStep = Math.max(0, Math.round(start))
    if (!fitsAfter(arrangementStepsWith(beat.value, copy ? '' : clipId, startStep, found.clip.length_steps))) return
    if (copy || target !== found.track) {
      if (target.clips.length >= MAX_CLIPS_PER_TRACK) return
      const clip: BeatClip = copy ? { ...copyClip(found.clip), start_step: startStep } : { ...found.clip, start_step: startStep }
      if (!copy) found.track.clips = found.track.clips.filter((item) => item.id !== clipId)
      target.clips.push(clip)
      selectedClipId.value = clip.id
      return
    }
    found.clip.start_step = startStep
    selectedClipId.value = clipId
  }

  // Clip の長さ（マスの数）を変える。音声の Clip は、音声の終わりまで
  function resizeClip(clipId: string, length: number) {
    clearMessages()
    const found = findClip(beat.value, clipId)
    if (!found) return
    let steps = Math.max(1, Math.round(length))
    if (found.clip.asset_id !== null) {
      const seconds = audioSeconds.value[found.clip.asset_id]
      if (seconds !== undefined) steps = Math.min(steps, secondsToSteps(seconds - found.clip.offset_seconds, beat.value.bpm))
    }
    if (!fitsAfter(arrangementStepsWith(beat.value, clipId, found.clip.start_step, steps))) return
    found.clip.length_steps = steps
  }

  // Clip を複製して、すぐ後ろに置く。置いた Clip を選ぶ
  function duplicateClip(clipId: string) {
    const found = findClip(beat.value, clipId)
    if (found) moveClip(clipId, found.track.id, found.clip.start_step + found.clip.length_steps, true)
  }

  function removeClip(clipId: string) {
    const found = findClip(beat.value, clipId)
    if (!found) return
    found.track.clips = found.track.clips.filter((clip) => clip.id !== clipId)
    if (selectedClipId.value === clipId) selectedClipId.value = null
  }

  // ---- 音声の Clip

  // 保存してある音声の素材の一覧を読む（Audio Clip の名前と、素材が消えていないかを見るのに使う）
  async function loadAudioAssets() {
    try {
      const res = await fetch('/api/assets')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) return
      audioAssets.value = (body as Asset[]).filter((asset) => asset.kind === 'audio')
      assetsLoaded.value = true
    } catch {
      // 読めなければ、素材が消えたかどうかは見ない（再生のときに読めなければ鳴らさない）
    }
  }

  // 音声の長さ（秒）を読んで覚えておく。読めなければ null
  async function measureAudio(assetId: string): Promise<number | null> {
    const buffer = await loadAudioBuffer(assetId)
    if (!buffer) return null
    audioSeconds.value = { ...audioSeconds.value, [assetId]: buffer.duration }
    return buffer.duration
  }

  // 音声の素材を、trackId の Track の後ろに、音声の長さで置く
  async function placeAudio(trackId: string, asset: Asset) {
    clearMessages()
    const track = findTrack(beat.value, trackId)
    if (!track || asset.kind !== 'audio') return
    if (!audioAssets.value.some((item) => item.id === asset.id)) audioAssets.value = [...audioAssets.value, asset]
    if (track.clips.length >= MAX_CLIPS_PER_TRACK) return
    const seconds = await measureAudio(asset.id)
    if (seconds === null) {
      error.value = t({ en: 'Could not load the audio.', ja: '音声を読み込めませんでした。' })
      return
    }
    const clip = newAudioClip(asset.id, trackEnd(track), secondsToSteps(seconds, beat.value.bpm))
    if (!fitsAfter(Math.max(lengthSteps.value, clip.start_step + clip.length_steps))) return
    track.clips.push(clip)
    selectedClipId.value = clip.id
  }

  // 音声のファイルを素材としてアップロードし、trackId の Track の後ろに置く
  async function uploadAudio(trackId: string, file: File) {
    clearMessages()
    const form = new FormData()
    form.append('file', file)
    try {
      const res = await fetch('/api/assets', { method: 'POST', body: form })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the audio', ja: '音声' }))}`
        return
      }
      const asset = body as Asset
      if (asset.kind !== 'audio') {
        error.value = t({ en: `${file.name}: Choose an audio file.`, ja: `${file.name}: 音声のファイルを選んでください。` })
        return
      }
      await placeAudio(trackId, asset)
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  // 素材が消えた（一覧に無い）音声の Clip を、まとめて消す
  function removeMissingClips() {
    const missing = new Set(missingClipIds.value)
    for (const track of beat.value.tracks) track.clips = track.clips.filter((clip) => !missing.has(clip.id))
    if (selectedClipId.value && missing.has(selectedClipId.value)) selectedClipId.value = null
    clearMessages()
  }

  // 置いてある音声の長さを読んでおく（音声の Clip の長さの上限に使う）
  function measureClips(next: BeatState) {
    for (const assetId of new Set(next.tracks.flatMap((track) => track.clips.flatMap((clip) => (clip.asset_id ? [clip.asset_id] : []))))) {
      void measureAudio(assetId)
    }
  }

  function replace(next: BeatState, id: string | null) {
    audio.stop()
    cursorStep.value = 0
    selectedClipId.value = null
    selection.value = null
    measureClips(next)
    beat.value = next
    beatId.value = id
    editingId.value = next.patterns[0]?.id ?? null
    savedContent.value = JSON.stringify(content(next))
  }

  // 新しいビートは、今選んでいるジャンルの見本から始める
  function newBeat() {
    clearMessages()
    replace(defaultBeat(t(NEW_BEAT_NAME), beat.value.genre ?? undefined, t), null)
  }

  // ジャンルを選ぶと、名前は残して、そのジャンルの見本（テンポと、種類ごとのパターンとその Clip）に入れ替える。
  // 再生中なら止めずに、次のマスから新しい見本を鳴らす
  function setGenre(genre: BeatGenre) {
    beat.value = defaultBeat(beat.value.name, genre, t)
    editingId.value = beat.value.patterns[0]?.id ?? null
    selectedClipId.value = null
    selection.value = null
    // 新しいビートで見本を選んだだけなら、書きかけとして残さない（名前を付けていれば残す）
    const named = beat.value.name !== NEW_BEAT_NAME.en && beat.value.name !== NEW_BEAT_NAME.ja
    plainContent.value = beatId.value === null && !named ? contentText.value : ''
  }

  // ---- 書きかけ（ブラウザーに残し、開いたときに戻す）

  // 残すのは、保存していない変更があるときだけ。再生・記録・表示の状態は残さない
  const draft = keepDraft<BeatDraft>(
    BEAT_DRAFT,
    () => (dirty.value && contentText.value !== plainContent.value ? { beatId: beatId.value, beat: beat.value } : null),
    (saved) => {
      measureClips(saved.beat)
      beat.value = saved.beat
      beatId.value = saved.beatId
      editingId.value = saved.beat.patterns[0]?.id ?? null
      // 保存していない変更がある状態にする
      savedContent.value = ''
    },
  )

  // 開いていたビートが無くなった（削除した）とき、直していなければ、消したものが書きかけとして戻ってこないようにする
  watch(
    beatId,
    (id) => {
      if (id === null && !dirty.value) plainContent.value = contentText.value
    },
    { flush: 'sync' },
  )

  // 書きかけが保存したビートを直していたものなら、今の保存した中身と比べられるようにする。
  // もう無ければ、新しいビートとして扱う
  async function checkSavedBeat() {
    const id = beatId.value
    if (id === null) return
    try {
      const res = await fetch(`/api/beats/${id}`)
      if (beatId.value !== id) return
      if (res.status === 404) {
        beatId.value = null
        return
      }
      if (!res.ok) return
      const saved = (await res.json()) as Beat
      // 待っている間に保存した・別のビートを開いたなら、そちらに任せる
      if (beatId.value === id && savedContent.value === '') savedContent.value = JSON.stringify(content(fromInput(saved)))
    } catch {
      // 確かめられなければ、保存していない変更があるままにしておく
    }
  }
  if (draft.resumed.value) void checkSavedBeat()

  // 最初からにする。書きかけを捨てて、画面を開いたときの新しいビートに戻す
  function startOver() {
    clearMessages()
    replace(defaultBeat(t(NEW_BEAT_NAME), undefined, t), null)
    view.value = 'arrangement'
    draft.finish()
  }

  async function refresh() {
    try {
      const res = await fetch('/api/beats')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Loading the saved beats', ja: '保存したビートの一覧' }))
        return
      }
      beats.value = body as BeatSummary[]
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  async function open(id: string) {
    clearMessages()
    try {
      const res = await fetch(`/api/beats/${id}`)
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Loading the beat', ja: 'ビート' }))
        return
      }
      const saved = body as Beat
      replace(fromInput(saved), saved.id)
      view.value = 'arrangement'
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  // 開いているビートを保存する。asNew なら、別のビートとして保存する
  async function save(asNew = false) {
    clearMessages()
    // 素材の無い音声の Clip があると、バックエンドが受け付けないので、先に知らせる
    if (missingClipIds.value.length > 0) {
      const count = missingClipIds.value.length
      error.value = t({
        en: `${count} audio ${count === 1 ? 'clip has' : 'clips have'} no asset (it was deleted). Remove ${count === 1 ? 'it' : 'them'} before saving.`,
        ja: `素材の無い Audio Clip が${count}個あります（素材が消されています）。消してから保存してください。`,
      })
      return
    }
    saving.value = true
    const input = content(beat.value)
    const id = asNew ? null : beatId.value
    try {
      const res = await fetch(id ? `/api/beats/${id}` : '/api/beats', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Saving the beat', ja: 'ビート' }))
        return
      }
      const saved = body as Beat
      beatId.value = saved.id
      beat.value.name = saved.name
      savedContent.value = JSON.stringify(content(beat.value))
      // 保存が済んだので、書きかけは消す
      draft.finish()
      notice.value = t({ en: 'Saved.', ja: '保存しました。' })
      await refresh()
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      saving.value = false
    }
  }

  // 一覧から消す（ファイルはバックエンドのごみ箱へ移る）。すぐなら知らせから元に戻せる
  async function remove(id: string, name: string) {
    clearMessages()
    try {
      const res = await fetch(`/api/beats/${id}`, { method: 'DELETE' })
      if (!res.ok && res.status !== 404) {
        const body: unknown = await res.json().catch(() => null)
        error.value = t(errorMessage(body, res.status, { en: 'Deleting the beat', ja: 'ビート' }))
        return
      }
      // 開いているビートを消したら、画面の中身は残して「まだ保存していない」扱いにする
      const opened = beatId.value === id ? { beat: beat.value, savedContent: savedContent.value } : null
      if (opened) {
        beatId.value = null
        savedContent.value = ''
      }
      await refresh()
      show(deletedMessage({ en: 'Beat', ja: 'ビート' }, name), {
        undo: () =>
          restoreItem(`/api/beats/${id}`, () => {
            // 開いたままなら、また上書き保存できるようにつなぎ直す（別のビートを開いた・別のビートとして保存したなら、そのまま）
            if (opened && beatId.value === null && beat.value === opened.beat) {
              beatId.value = id
              savedContent.value = opened.savedContent
            }
            return refresh()
          }),
      })
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  // ビートを音声ファイルにして、ダウンロードする・音声の素材として保存する。mp3 はバックエンド（ffmpeg）で変換する。
  // 範囲を選んでいれば、その範囲だけを書き出し、ファイル名に範囲（「 bars 3-4」）を足す
  async function exportAudio() {
    if (exportProblem.value) return
    exporting.value = true
    clearMessages()
    // 書き出しは、Track の ▶ で1つの Track だけを鳴らしていても、全部の Track で行う
    const target: PlayScope = scope.value.kind === 'pattern' ? scope.value : { ...scope.value, trackId: null }
    try {
      const wav = await audio.render(beat.value, target, exportLength.value)
      let file = new Blob([wav], { type: 'audio/wav' })
      if (format.value === 'mp3') {
        const form = new FormData()
        form.append('file', file, 'beat.wav')
        const res = await fetch('/api/beats/mp3', { method: 'POST', body: form })
        if (!res.ok) {
          const body: unknown = await res.json().catch(() => null)
          error.value = t(errorMessage(body, res.status, { en: 'Converting to mp3', ja: 'mp3' }))
          return
        }
        file = await res.blob()
      }
      const name = exportFileName(beat.value.name, format.value, target.kind === 'range' ? rangeFileSuffix(target) : '')
      if (exportSaveAsset.value) {
        const form = new FormData()
        form.append('file', file, name)
        const res = await fetch('/api/assets', { method: 'POST', body: form })
        if (!res.ok) {
          const body: unknown = await res.json().catch(() => null)
          error.value = t(errorMessage(body, res.status, { en: 'Saving as an asset', ja: '素材への保存' }))
          return
        }
        // ♪の一覧（音声を置く）にすぐ出す
        void loadAudioAssets()
      }
      if (exportDownload.value) download(file, name)
      const seconds = exportDuration.value.toFixed(1)
      if (!exportSaveAsset.value) {
        notice.value = t({ en: `Exported ${name} (${seconds} s).`, ja: `${name}（${seconds}秒）を書き出しました。` })
      } else if (!exportDownload.value) {
        notice.value = t({ en: `Saved ${name} (${seconds} s) as an audio asset.`, ja: `${name}（${seconds}秒）を音声の素材に保存しました。` })
      } else {
        notice.value = t({
          en: `Exported ${name} (${seconds} s) and saved it as an audio asset.`,
          ja: `${name}（${seconds}秒）を書き出し、音声の素材に保存しました。`,
        })
      }
    } catch {
      error.value = t({
        en: 'Could not export. Check that Docker is running and try again.',
        ja: '書き出せませんでした。Docker が動いているか確かめて、もう一度試してください。',
      })
    } finally {
      exporting.value = false
    }
  }

  return {
    beat,
    view,
    playheadStep,
    selection,
    playingTrackId,
    toggleTrackPlay,
    selectionLabel: computed(() => (selection.value ? rangeLabel(selection.value) : null)),
    selectRange,
    selectedClipId,
    audioAssets,
    audioSeconds,
    missingClipIds,
    seek,
    selectClip,
    moveClip,
    resizeClip,
    duplicateClip,
    removeClip,
    loadAudioAssets,
    measureAudio,
    placeAudio,
    uploadAudio,
    removeMissingClips,
    editingId,
    editing,
    editingTrack,
    lengthSteps,
    beatId,
    dirty,
    draft,
    startOver,
    beats,
    saving,
    exporting,
    error,
    notice,
    exportMode,
    repeatTimes,
    exportSecondsChoice,
    format,
    exportDownload,
    exportSaveAsset,
    recording,
    exportDuration,
    exportProblem,
    playing: audio.playing,
    currentStep: audio.currentStep,
    loadingSounds: audio.loading,
    setBpm,
    setBars,
    showArrangement,
    editPattern,
    placePattern,
    addPattern,
    duplicatePattern,
    renamePattern,
    removePattern,
    addRow,
    switchVariant,
    removeRow,
    addTrack,
    removeTrack,
    renameTrack,
    toggle,
    shiftPitch,
    audition,
    hitPad,
    togglePlay,
    stop: audio.stop,
    dispose: audio.dispose,
    newBeat,
    setGenre,
    refresh,
    open,
    save,
    remove: (id: string, name: string) => oneByOne(() => remove(id, name)),
    exportAudio,
  }
}

function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // ダウンロードが始まってから片付ける
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
