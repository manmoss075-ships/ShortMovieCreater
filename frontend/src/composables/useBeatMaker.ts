import { computed, ref, watch } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import {
  defaultPattern,
  exportFileName,
  exportSeconds,
  fromInput,
  INSTRUMENTS,
  isPitched,
  MAX_BPM,
  insertRow,
  MAX_EXPORT_SECONDS,
  MAX_ROWS,
  MAX_TRACKS,
  MIN_BPM,
  NEW_BEAT_NAME,
  newRow,
  newTrackState,
  nextVariant,
  resizeSteps,
  shiftNote,
  toggleStep,
  toInput,
  TRACK_KINDS,
  UNTITLED_BEAT_NAME,
  type BeatPattern,
  type ExportLength,
} from '../modules/beat.ts'
import type { Beat, BeatGenre, BeatInstrument, BeatSummary } from '../types/api.ts'
import { useBeatAudio } from './useBeatAudio.ts'
import { useLocale } from './useLocale.ts'

export type ExportFormat = 'wav' | 'mp3'

// 「ビートを作る」の画面の状態。打ち込み・再生・保存・書き出し
export function useBeatMaker() {
  const { t, locale } = useLocale()
  // 保存する形。名前が空なら、今の言語の「名前のないビート」にする
  const content = (value: BeatPattern) => toInput(value, t(UNTITLED_BEAT_NAME))
  const pattern = ref<BeatPattern>(defaultPattern(t(NEW_BEAT_NAME), undefined, t))
  // 開いているビートのID。まだ保存していなければ null
  const beatId = ref<string | null>(null)
  // 最後に保存した（開いた）ときの中身。変更があるか（保存が要るか）を見分けるのに使う
  const savedContent = ref(JSON.stringify(content(pattern.value)))
  const dirty = computed(() => JSON.stringify(content(pattern.value)) !== savedContent.value)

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

  const audio = useBeatAudio(() => pattern.value)

  // 表示言語が変わったら、まだ保存していない新しいビートの名前（「新しいビート」のまま）も今の言語にする。
  // 画面を開いた直後は、保存してある表示言語を読み終える前の言語で名前を付けているため
  watch(locale, () => {
    // 既定の名前のままの Track（Drums・ドラム など）も、今の言語の名前にする。Track はまだ保存しないので、変更あり扱いにならない
    for (const track of pattern.value.tracks) {
      const kind = Object.values(TRACK_KINDS).find(({ label }) => track.name === label.en || track.name === label.ja)
      if (kind) track.name = t(kind.label)
    }
    const name = pattern.value.name
    if (beatId.value !== null || (name !== NEW_BEAT_NAME.en && name !== NEW_BEAT_NAME.ja)) return
    const wasDirty = dirty.value
    pattern.value.name = t(NEW_BEAT_NAME)
    // 名前を替えただけで「保存していない変更あり」にしない
    if (!wasDirty) savedContent.value = JSON.stringify(content(pattern.value))
  })

  watch(
    () => pattern.value.bpm,
    (bpm) => audio.setBpm(bpm),
  )
  // 消した行の音の部品を片付ける
  watch(
    () => pattern.value.rows.map((row) => row.key).join(','),
    () => audio.prune(new Set(pattern.value.rows.map((row) => row.key))),
  )

  const exportLength = computed<ExportLength>(() =>
    exportMode.value === 'repeat'
      ? { mode: 'repeat', times: Math.max(1, Math.round(repeatTimes.value) || 1) }
      : { mode: 'seconds', seconds: exportSecondsChoice.value },
  )
  const exportDuration = computed(() => exportSeconds(exportLength.value, pattern.value.bpm, pattern.value.bars))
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
    pattern.value.bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value)))
  }

  function setBars(bars: number) {
    pattern.value.bars = bars
    for (const row of pattern.value.rows) row.steps = resizeSteps(row.steps, bars)
  }

  // trackId の Track に、音の行を足す（その Track の行の最後に入れる）
  function addRow(trackId: string, instrument: BeatInstrument) {
    if (pattern.value.rows.length >= MAX_ROWS) return
    insertRow(pattern.value, newRow(instrument, pattern.value.bars, trackId))
    // 閉じている Track に足したら、足した行が見えるように開く
    const track = pattern.value.tracks.find((item) => item.id === trackId)
    if (track) track.collapsed = false
  }

  // 行の音を、同じ仲間の次（direction が 1）か前（-1）の種類に替える。打ち込みと音量はそのまま。
  // 止まっていれば、替えた音をすぐ鳴らして聴き比べられるようにする
  function switchVariant(rowIndex: number, direction: 1 | -1) {
    const row = pattern.value.rows[rowIndex]
    const next = nextVariant(row.instrument, direction)
    if (next === row.instrument) return
    row.instrument = next
    if (!audio.playing.value) void audition(rowIndex)
  }

  function removeRow(index: number) {
    pattern.value.rows.splice(index, 1)
  }

  // Track を後ろに足す。name が空なら「Track 3」のような名前にする
  function addTrack(name = '') {
    if (pattern.value.tracks.length >= MAX_TRACKS) return
    const fallback = t({ en: `Track ${pattern.value.tracks.length + 1}`, ja: `トラック${pattern.value.tracks.length + 1}` })
    pattern.value.tracks.push(newTrackState(name.trim() || fallback))
  }

  // Track を消す。Track に入っている行も一緒に消す
  function removeTrack(trackId: string) {
    pattern.value.tracks = pattern.value.tracks.filter((track) => track.id !== trackId)
    pattern.value.rows = pattern.value.rows.filter((row) => row.trackId !== trackId)
  }

  // Track の名前を変える。空にしたら、前の名前に戻す
  function renameTrack(trackId: string, name: string) {
    const track = pattern.value.tracks.find((item) => item.id === trackId)
    if (track && name.trim()) track.name = name.trim().slice(0, 100)
  }

  function toggle(rowIndex: number, stepIndex: number) {
    const row = pattern.value.rows[rowIndex]
    row.steps = toggleStep(row, stepIndex)
    const step = row.steps[stepIndex]
    // 点けたときは、止まっていれば音を試しに鳴らす
    if (step && !audio.playing.value) void audition(rowIndex, stepIndex)
  }

  // 点いているマスの高さを半音 semitones だけ動かす
  function shiftPitch(rowIndex: number, stepIndex: number, semitones: number) {
    const row = pattern.value.rows[rowIndex]
    const step = row.steps[stepIndex]
    if (!step || !isPitched(row.instrument)) return
    const note = shiftNote(row.instrument, step.note ?? '', semitones)
    if (note === step.note) return
    row.steps[stepIndex] = { note }
    if (!audio.playing.value) void audition(rowIndex, stepIndex)
  }

  // 行の音を試しに鳴らす。stepIndex を省くと、その音の基本の高さで鳴らす
  async function audition(rowIndex: number, stepIndex?: number) {
    const row = pattern.value.rows[rowIndex]
    const step = (stepIndex === undefined ? null : row.steps[stepIndex]) ?? { note: null }
    try {
      await audio.audition(row, step)
    } catch {
      error.value = t({ en: 'Could not load the sounds. Reload the page.', ja: '音を読み込めませんでした。画面を読み込み直してください。' })
    }
  }

  // 行のパッドを叩く。音をすぐ鳴らし、記録中で再生中なら、いちばん近いマスに打ち込む（点いていれば、そのまま）
  async function hitPad(rowIndex: number) {
    const row = pattern.value.rows[rowIndex]
    if (!row) return
    const note = isPitched(row.instrument) ? INSTRUMENTS[row.instrument].defaultNote : null
    try {
      const step = await audio.hit(row, { note })
      if (recording.value && step >= 0 && !row.steps[step]) row.steps = toggleStep(row, step)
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

  function replace(next: BeatPattern, id: string | null) {
    audio.stop()
    pattern.value = next
    beatId.value = id
    savedContent.value = JSON.stringify(content(next))
  }

  // 新しいビートは、今選んでいるジャンルの見本から始める
  function newBeat() {
    clearMessages()
    replace(defaultPattern(t(NEW_BEAT_NAME), pattern.value.genre ?? undefined, t), null)
  }

  // ジャンルを選ぶと、名前は残して、そのジャンルの見本（テンポと打ち込み）に入れ替える。
  // 行は既定の分け方で Track に振り分け直す。再生中なら止めずに、次のマスから新しい見本を鳴らす
  function setGenre(genre: BeatGenre) {
    pattern.value = defaultPattern(pattern.value.name, genre, t)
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
      const beat = body as Beat
      replace(fromInput(beat, t), beat.id)
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    }
  }

  // 開いているビートを保存する。asNew なら、別のビートとして保存する
  async function save(asNew = false) {
    saving.value = true
    clearMessages()
    const input = content(pattern.value)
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
      const beat = body as Beat
      beatId.value = beat.id
      pattern.value.name = beat.name
      savedContent.value = JSON.stringify(content(pattern.value))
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
      const wav = await audio.render(pattern.value, exportLength.value)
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
      download(file, exportFileName(pattern.value.name, format.value))
      const name = exportFileName(pattern.value.name, format.value)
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
    pattern,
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
