import { computed, ref, watch } from 'vue'
import { countUnread, jobStatusKey } from '../modules/notification.ts'
import type { AppNotification } from '../types/api.ts'
import { useJobs } from './useJobs.ts'

// ヘッダーのベルに出す通知。ヘッダーに1つだけ置くので、関数の外に1つだけ持つ
const notifications = ref<AppNotification[]>([])
const unreadCount = computed(() => countUnread(notifications.value))
const { jobs, openJob } = useJobs()

// バックエンドから通知の一覧を取り直す
async function refresh() {
  try {
    const res = await fetch('/api/notifications')
    if (res.ok) notifications.value = (await res.json()) as AppNotification[]
  } catch {
    // つながらない間は前の一覧を出したままにする
  }
}

// 通知はタスクが終わったときに来る。タスクの一覧は実行中の間だけ取り直しているので、
// その中で終わったタスクがあれば（状態の並びが変われば）、通知も取り直す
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

// 通知のタスクがまだ一覧にあるか（消したタスクは開けない）
function canOpen(notification: AppNotification): boolean {
  return jobs.value.some((job) => job.id === notification.job_id)
}

// 通知のタスクを、タスクのページで開く
function open(notification: AppNotification) {
  if (canOpen(notification)) openJob(notification.job_id)
}

// ヘッダーのベルの通知
export function useNotifications() {
  return { notifications, unreadCount, refresh, markAllRead, clearAll, canOpen, open }
}
