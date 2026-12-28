import type { AppNotification, Job } from '../types/api.ts'

// まだ見ていない通知の数
export function countUnread(notifications: AppNotification[]): number {
  return notifications.filter((notification) => !notification.read).length
}

// タスクの状態の並び。これが変わったら（終わった・消えたタスクがあれば）通知を取り直す
export function jobStatusKey(jobs: Job[]): string {
  return jobs.map((job) => `${job.id}:${job.status}`).join(',')
}

// 通知の時刻を「14:05」、今日でなければ「11/27 14:05」の形にする
export function formatNotifiedAt(iso: string, now: Date = new Date()): string {
  const at = new Date(iso)
  const time = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
  return at.toDateString() === now.toDateString() ? time : `${at.getMonth() + 1}/${at.getDate()} ${time}`
}
