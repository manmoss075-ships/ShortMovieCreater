import { computed, ref, watch } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import type { MovieJob } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useMovieEditor } from './useMovieEditor.ts'
import { useProjectEditor } from './useProjectEditor.ts'
import { useVideoLibrary } from './useVideoLibrary.ts'

// 開いている作品の書き出し。編集の画面にとどまったまま、1本の動画にする。
// 編集の画面と書き出しの欄で同じものを見るので、関数の外に1つだけ持つ

// 書き出しの欄を開いているか
const panelOpen = ref(false)
// 書き出しを頼んでいる途中か（保存してから頼むので、少しかかる）
const requesting = ref(false)
// 頼めなかった理由
const requestError = ref<string | Localized | null>(null)
// この画面で終わるのを見届けた書き出し。前に終わっていたものを、いま終わったように知らせないため
const finishedId = ref<string | null>(null)

const { jobs, trackJob, removeJob } = useJobs()
const { videos, reload: reloadVideos } = useVideoLibrary()
const { submit, problem, error: editorError } = useMovieEditor()
const { openId, saveState, saveNow } = useProjectEditor()

// 開いている作品の、いちばん新しい書き出し（一覧は新しい順）
const job = computed(() => jobs.value.find((item): item is MovieJob => item.kind === 'movie' && openId.value !== null && item.project_id === openId.value) ?? null)
const exporting = computed(() => requesting.value || job.value?.status === 'running')
// この作品から作った動画。新しい順
const exported = computed(() => videos.value.filter((video) => openId.value !== null && video.project_id === openId.value))
const failure = computed(() => requestError.value ?? (job.value?.status === 'failed' ? job.value.error : null))
const justFinished = computed(() => job.value?.status === 'done' && job.value.id === finishedId.value)

// 別の作品を開いたら、前の作品の状態を持ち越さない
watch(
  openId,
  (id) => {
    panelOpen.value = false
    requesting.value = false
    requestError.value = null
    // 一覧を通らずに URL から開いたときも、この作品から作った動画を出せるようにする
    if (id !== null) void reloadVideos()
  },
  { flush: 'sync', immediate: true },
)

// 終わったことに気づけるよう、欄を開いて知らせる
watch(job, (next, before) => {
  if (!next || next.id !== before?.id || before.status !== 'running' || next.status === 'running') return
  panelOpen.value = true
  if (next.status === 'done') finishedId.value = next.id
})

const NOT_SAVED: Localized = {
  en: 'Could not export because your changes are not saved yet.',
  ja: '変更を保存できていないので、書き出せませんでした。',
}
const CONFLICT: Localized = {
  en: 'Could not export because the project was changed on another screen. Reload it first.',
  ja: '別の画面で変更されているので、書き出せませんでした。先に読み込み直してください。',
}

// 今の内容を保存してから、書き出しを頼む。何を書き出したかを作品と突き合わせるので、保存できなければ頼まない
async function start() {
  const id = openId.value
  if (id === null || exporting.value) return
  requesting.value = true
  requestError.value = null
  panelOpen.value = true
  const saved = await saveNow()
  // 待っている間に別の作品を開いたら、やめる
  if (openId.value !== id) return
  if (!saved) {
    requestError.value = saveState.value === 'conflict' ? CONFLICT : NOT_SAVED
    requesting.value = false
    return
  }
  const started = await submit(id)
  if (started) trackJob(started)
  if (openId.value !== id) return
  requesting.value = false
  if (started) return
  // 理由は、この欄に出す
  requestError.value = editorError.value || problem.value
  editorError.value = ''
}

// 書き出しをやめる
async function cancel() {
  if (job.value?.status === 'running') await removeJob(job.value.id)
}

export function useProjectExport() {
  return { panelOpen, requesting, exporting, job, exported, failure, justFinished, start, cancel }
}
