import type { VideoJob, VideoJobStatus } from '../types/api.ts'

// 状態の表示名
export const STATUS_LABELS: Record<VideoJobStatus, string> = {
  running: '実行中',
  done: '完了',
  failed: '失敗',
}

// タスクの種類の表示名。作ってある動画を直すタスクは「修正」、新しく作るタスクは「作成」
export function kindLabel(job: VideoJob): string {
  return job.source_video_id === null ? '作成' : '修正'
}

// 秒数を「45秒」「2分5秒」の形にする
export function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0 ? `${minutes}分${rest}秒` : `${rest}秒`
}

// 実行中のタスクの数
export function countRunning(jobs: VideoJob[]): number {
  return jobs.filter((job) => job.status === 'running').length
}

// 一覧の中の1件を新しい内容に入れ替える。一覧に無ければ先頭に足す
export function upsertJob(jobs: VideoJob[], job: VideoJob): VideoJob[] {
  return jobs.some((j) => j.id === job.id) ? jobs.map((j) => (j.id === job.id ? job : j)) : [job, ...jobs]
}
