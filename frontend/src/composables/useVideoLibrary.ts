import { computed, ref, watch } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import { finishedVideoIds } from '../modules/job.ts'
import { deletedMessage, putByDate } from '../modules/undo.ts'
import { videoName } from '../modules/video.ts'
import type { Video } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'
import { useNavigation } from './useNavigation.ts'
import { useUndoNotice } from './useUndoNotice.ts'

// 作った動画の一覧。新しい順。
// 作った動画の画面・ホーム・Movie Editor の「できあがった動画」・タスクの画面が同じ一覧を見るので、関数の外に1つだけ持つ
const videos = ref<Video[]>([])
// 一覧を一度でも読めたか
const loaded = ref(false)
const loading = ref(false)
// 一覧を読めなかった理由と、名前の変更・削除ができなかった理由
const loadError = ref('')
const error = ref('')
// 大きく再生している動画のID
const selectedId = ref<string | null>(null)
const selected = computed(() => videos.value.find((video) => video.id === selectedId.value) ?? null)
// 読み込みの回数と、名前を変えた・削除した・元に戻した回数。古い応答で新しい一覧を上書きしないために使う
let loads = 0
let edits = 0

const { jobs } = useJobs()
const { go } = useNavigation()
const { t } = useLocale()
const { show, restoreItem, oneByOne } = useUndoNotice()

async function reload() {
  const load = ++loads
  const editsBefore = edits
  loading.value = true
  try {
    const res = await fetch('/api/videos')
    const body: unknown = await res.json().catch(() => null)
    // 待っている間に、もう一度読み始めていたら、そちらに任せる
    if (load !== loads) return
    // 待っている間に名前の変更・削除・元に戻すが済んでいたら、この応答には入っていないかもしれないので読み直す
    if (editsBefore !== edits) {
      void reload()
      return
    }
    if (!res.ok) {
      loadError.value = t(errorMessage(body, res.status, { en: 'Loading the video list', ja: '作った動画の一覧' }))
      return
    }
    videos.value = body as Video[]
    loaded.value = true
    loadError.value = ''
  } catch {
    if (load === loads) loadError.value = t(CANNOT_CONNECT)
  } finally {
    if (load === loads) loading.value = false
  }
}

// タスクの一覧に、まだ一覧に無い動画ができていたら読み直す（作り終わったとき、画面を開いてタスクの一覧を読んだとき）
watch(
  () => finishedVideoIds(jobs.value).join(','),
  () => {
    const known = new Set(videos.value.map((video) => video.id))
    if (finishedVideoIds(jobs.value).some((id) => !known.has(id))) void reload()
  },
)

// 動画に名前を付ける。空なら名前を消し、日付の表示に戻す。変えられなければ、理由を出して false
async function rename(id: string, title: string): Promise<boolean> {
  error.value = ''
  try {
    const res = await fetch(`/api/videos/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      error.value = t(errorMessage(body, res.status, { en: 'Renaming the video', ja: '動画の名前' }))
      return false
    }
    edits++
    videos.value = videos.value.map((video) => (video.id === id ? (body as Video) : video))
    return true
  } catch {
    error.value = t(CANNOT_CONNECT)
    return false
  }
}

// 動画を削除する。画面から見えなくなり（ファイルはバックエンドのごみ箱へ移る）、すぐなら知らせから元に戻せる。
// note は知らせに添える文、onGone は元に戻されないまま知らせが消えたときの処理
async function remove(video: Video, options: { note?: Localized; onGone?: () => void } = {}) {
  const { id } = video
  error.value = ''
  try {
    const res = await fetch(`/api/videos/${id}`, { method: 'DELETE' })
    // 404 は、もう無い（ほかの画面で消した）ということなので、消せたものとして扱う
    if (!res.ok && res.status !== 404) {
      const body: unknown = await res.json().catch(() => null)
      error.value = t(errorMessage(body, res.status, { en: 'Deleting the video', ja: '動画の削除' }))
      return
    }
    edits++
    videos.value = videos.value.filter((item) => item.id !== id)
    // 元に戻したときに、また大きく開いて再生が始まらないようにする
    if (selectedId.value === id) closeVideo()
    show(deletedMessage({ en: 'Video', ja: '動画' }, videoName(video), options.note), {
      undo: () =>
        restoreItem<Video>(`/api/videos/${id}`, (restored) => {
          edits++
          videos.value = putByDate(videos.value, restored, (item) => item.created_at)
        }),
      onGone: options.onGone,
    })
  } catch {
    error.value = t(CANNOT_CONNECT)
  }
}

// 作った動画の画面で、その動画を大きく再生する
function openVideo(id: string) {
  error.value = ''
  selectedId.value = id
  go('videos')
}

function closeVideo() {
  selectedId.value = null
}

// 作った動画の一覧と、大きく再生している動画
export function useVideoLibrary() {
  return {
    videos,
    loaded,
    loading,
    loadError,
    error,
    selected,
    reload,
    rename,
    remove: (...args: Parameters<typeof remove>) => oneByOne(() => remove(...args)),
    openVideo,
    closeVideo,
  }
}
