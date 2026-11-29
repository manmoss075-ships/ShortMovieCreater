import { computed, ref, watch } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import {
  appendClip,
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
  scopeSteps,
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
} from '../modules/beat.ts'
import type { Beat, BeatGenre, BeatInstrument, BeatSummary } from '../types/api.ts'
import { useBeatAudio } from './useBeatAudio.ts'
import { useLocale } from './useLocale.ts'

export type ExportFormat = 'wav' | 'mp3'

// 編集画面の表示。アレンジ表示（Track の上に Clip を並べる）か、パターン編集表示（1つのパターンを打ち込む）
export type BeatView = 'arrangement' | 'pattern'

// 「ビートを作る」の画面の状態。打ち込み・パターンとアレンジ・再生・保存・書き出し
export function useBeatMaker() {
  const { t, locale } = useLocale()
  // 保存する形。名前が空なら、今の言語の「名前のないビート」にする
  const content = (value: BeatState) => toInput(value, t(UNTITLED_BEAT_NAME))
  const beat = ref<BeatState>(defaultBeat(t(NEW_BEAT_NAME), undefined, t))
  // 開いているビートのID。まだ保存していなければ null
  const beatId = ref<string | null>(null)
  // 最後に保存した（開いた）ときの中身。変更があるか（保存が要るか）を見分けるのに使う
  const savedContent = ref(JSON.stringify(content(beat.value)))
  const dirty = computed(() => JSON.stringify(content(beat.value)) !== savedContent.value)

  const view = ref<BeatView>('arrangement')
  // 選んでいる（パターン編集表示で打ち込む）パターンのID
  const editingId = ref<string | null>(beat.value.patterns[0]?.id ?? null)
  const editing = computed(() => findPattern(beat.value, editingId.value) ?? null)
  const editingTrack = computed(() => findTrack(beat.value, editing.value?.trackId ?? null) ?? null)
  // 再生・書き出しで鳴らすもの。パターン編集表示なら編集中のパターンを繰り返し、アレンジ表示ならアレンジ全体
  const scope = computed<PlayScope>(() =>
    view.value === 'pattern' && editing.value ? { kind: 'pattern', patternId: editing.value.id } : { kind: 'arrangement' },
  )
  const lengthSteps = computed(() => arrangementSteps(beat.value))

  const beats = ref<BeatSummary[]>([])
  const saving = ref(false)
  const exporting = ref(false)
  const error = ref('')
  const notice = ref('')

  const exportMode = ref<ExportLength['mode']>('repeat')
  const repeatTimes = ref(8)
  const exportSecondsChoice = ref(30)
  const format = ref<ExportFormat>('wav')
  // 再生中にパッドを叩いたら、そのタイミングのマスに打ち込むか
  const recording = ref(false)

  const audio = useBeatAudio(
    () => beat.value,
    () => scope.value,
  )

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
  const exportProblem = computed(() =>
    exportDuration.value > MAX_EXPORT_SECONDS
      ? t({
          en: `You can export up to ${MAX_EXPORT_SECONDS} seconds. Reduce the number of repeats.`,
          ja: `書き出せるのは${MAX_EXPORT_SECONDS}秒までです。くり返す回数を減らしてください。`,
        })
      : '',
  )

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

  async function togglePlay() {
    if (audio.playing.value) {
      audio.stop()
      return
    }
    try {
      await audio.play()
    } catch {
      error.value = t({ en: 'Could not load the sounds. Reload the page.', ja: '音を読み込めませんでした。画面を読み込み直してください。' })
    }
  }

  function replace(next: BeatState, id: string | null) {
    audio.stop()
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
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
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
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    }
  }

  // 開いているビートを保存する。asNew なら、別のビートとして保存する
  async function save(asNew = false) {
    saving.value = true
    clearMessages()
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
      notice.value = t({ en: 'Saved.', ja: '保存しました。' })
      await refresh()
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    } finally {
      saving.value = false
    }
  }

  async function remove(id: string) {
    clearMessages()
    try {
      const res = await fetch(`/api/beats/${id}`, { method: 'DELETE' })
      if (!res.ok && res.status !== 404) {
        const body: unknown = await res.json().catch(() => null)
        error.value = t(errorMessage(body, res.status, { en: 'Deleting the beat', ja: 'ビート' }))
        return
      }
      // 開いているビートを消したら、画面の中身は残して「まだ保存していない」扱いにする
      if (beatId.value === id) {
        beatId.value = null
        savedContent.value = ''
      }
      await refresh()
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    }
  }

  // ビートを音声ファイルにしてダウンロードする。mp3 はバックエンド（ffmpeg）で変換する
  async function exportAudio() {
    if (exportProblem.value) return
    exporting.value = true
    clearMessages()
    try {
      const wav = await audio.render(beat.value, scope.value, exportLength.value)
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
      const name = exportFileName(beat.value.name, format.value)
      download(file, name)
      const seconds = exportDuration.value.toFixed(1)
      notice.value = t({ en: `Exported ${name} (${seconds} s).`, ja: `${name} を書き出しました（${seconds}秒）。` })
    } catch {
      error.value = t({
        en: 'Could not export. Check that the backend is running and try again.',
        ja: '書き出せませんでした。バックエンドが動いているか確かめて、もう一度試してください。',
      })
    } finally {
      exporting.value = false
    }
  }

  return {
    beat,
    view,
    editingId,
    editing,
    editingTrack,
    lengthSteps,
    beatId,
    dirty,
    beats,
    saving,
    exporting,
    error,
    notice,
    exportMode,
    repeatTimes,
    exportSecondsChoice,
    format,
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
    remove,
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
