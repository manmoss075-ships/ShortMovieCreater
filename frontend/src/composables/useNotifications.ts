import { computed, ref, watch } from 'vue'
import { countUnread, jobStatusKey } from '../modules/notification.ts'
import type { AppNotification, Job } from '../types/api.ts'
import { jobPlace } from './useJobPlaces.ts'
import { useJobs } from './useJobs.ts'
import { useNavigation } from './useNavigation.ts'
import { useProjectAi } from './useProjectAi.ts'
import { useProjectEditor } from './useProjectEditor.ts'
import { useProjectExport } from './useProjectExport.ts'
import { useProjects } from './useProjects.ts'
import { useVideoLibrary } from './useVideoLibrary.ts'

// ヘッダーのベルに出す、終わったものの通知と、いま進んでいるもの。ヘッダーに1つだけ置くので、関数の外に1つだけ持つ
const notifications = ref<AppNotification[]>([])
const unreadCount = computed(() => countUnread(notifications.value))

const { jobs, removeJob } = useJobs()
const { go } = useNavigation()
const { projects, loaded: projectsLoaded } = useProjects()
const { videos, loaded: videosLoaded, reload: reloadVideos, openVideo } = useVideoLibrary()
const { openId, openProject } = useProjectEditor()
const { panelOpen } = useProjectExport()
const { stopWaiting } = useProjectAi()

// バックエンドから通知の一覧を取り直す
async function refresh() {
  try {
    const res = await fetch('/api/notifications')
    if (res.ok) notifications.value = (await res.json()) as AppNotification[]
  } catch {
    // つながらない間は前の一覧を出したままにする
  }
}

// 通知は、頼んだものが終わったときに来る。一覧は実行中の間だけ取り直しているので、
// その中で終わったものがあれば（状態の並びが変われば）、通知も取り直す
watch(() => jobStatusKey(jobs.value), refresh)

// ベルを開いたら、すべて見たことにする
async function markAllRead() {
  if (unreadCount.value === 0) return
  notifications.value = notifications.value.map((notification) => ({ ...notification, read: true }))
  try {
    const res = await fetch('/api/notifications/read', { method: 'POST' })
    if (res.ok) notifications.value = (await res.json()) as AppNotification[]
  } catch {
    // 次に取り直したときに、未読として出直すだけ
  }
}

// 通知をすべて消す
async function clearAll() {
  try {
    const res = await fetch('/api/notifications', { method: 'DELETE' })
    if (res.ok) notifications.value = []
  } catch {
    // つながらなければ消さずに残す
  }
}

function jobOf(id: string): Job | null {
  return jobs.value.find((job) => job.id === id) ?? null
}

// ---- 押したときの行き先

// 開ける作品のID。消した作品なら null
function existingProject(id: string | null | undefined): string | null {
  if (!id) return null
  return !projectsLoaded.value || projects.value.some((project) => project.id === id) ? id : null
}

function videoTarget(id: string | null | undefined): (() => void) | null {
  if (!id || (videosLoaded.value && !videos.value.some((video) => video.id === id))) return null
  return () => {
    openVideo(id)
    if (!videosLoaded.value) void reloadVideos()
  }
}

// 書き出したものは、その作品の書き出しの欄を開く
async function openExport(id: string) {
  if (await openProject(id)) panelOpen.value = true
}

// ジョブの行き先を開く関数。開けるものが無ければ null。
// 作品のものなら作品、AIが直した動画はその動画（まだ・失敗ならもとの動画）、作品に入れていない取り込み・声は素材
function targetOf(id: string): (() => void) | null {
  const job = jobOf(id)
  if (job?.kind === 'movie') {
    const exported = existingProject(job.project_id)
    if (exported) return () => void openExport(exported)
  }
  const project = existingProject(jobPlace(id)?.projectId)
  if (project) return () => void openProject(project)
  if (!job) return null
  if (job.kind === 'youtube_import' || job.kind === 'narration') return job.asset ? () => go('assets') : null
  return videoTarget(job.video?.id ?? (job.kind === 'video' ? job.source_video_id : null))
}

// 途中でやめる。作品が待っているものなら、待つのもやめる
async function stop(job: Job) {
  if (!(await removeJob(job.id))) return
  const place = jobPlace(job.id)
  if (place?.ticket && place.projectId === openId.value) stopWaiting(place.ticket)
}

export function useNotifications() {
  return { notifications, unreadCount, refresh, markAllRead, clearAll, jobOf, targetOf, stop }
}
