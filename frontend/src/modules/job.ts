import type { Job, JobStatus } from '../types/api.ts'

// 状態の表示名
export const STATUS_LABELS: Record<JobStatus, string> = {
  running: '実行中',
  done: '完了',
  failed: '失敗',
}

// タスクの種類の表示名。動画は、新しく作るタスクが「作成」、作ってある動画を直すタスクが「修正」
export function kindLabel(job: Job): string {
  if (job.kind === 'youtube_import') return 'YouTube取り込み'
  if (job.kind === 'layout') return '縦型レイアウト'
  if (job.kind === 'concat') return 'つなぎ合わせ'
  return job.source_video_id === null ? '作成' : '修正'
}

// 秒数を「45秒」「2分5秒」の形にする
export function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0 ? `${minutes}分${rest}秒` : `${rest}秒`
}

// 実行中のタスクの数
export function countRunning(jobs: Job[]): number {
  return jobs.filter((job) => job.status === 'running').length
}

// 一覧の中の1件を新しい内容に入れ替える。一覧に無ければ先頭に足す
export function upsertJob(jobs: Job[], job: Job): Job[] {
  return jobs.some((j) => j.id === job.id) ? jobs.map((j) => (j.id === job.id ? job : j)) : [job, ...jobs]
}
