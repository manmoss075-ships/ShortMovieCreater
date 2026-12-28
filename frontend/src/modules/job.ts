import type { Job, JobStatus } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 状態の表示名
export const STATUS_LABELS: Record<JobStatus, Localized> = {
  running: { en: 'Running', ja: '実行中' },
  done: { en: 'Done', ja: '完了' },
  failed: { en: 'Failed', ja: '失敗' },
}

// タスクの種類の表示名。動画は、新しく作るタスクが「作成」、作ってある動画を直すタスクが「修正」
export function kindLabel(job: Job): Localized {
  if (job.kind === 'youtube_import') return { en: 'YouTube import', ja: 'YouTube取り込み' }
  if (job.kind === 'layout') return { en: 'Vertical layout', ja: '縦型レイアウト' }
  if (job.kind === 'movie') return { en: 'Movie', ja: 'Movie' }
  if (job.kind === 'narration') return { en: 'Narration', ja: 'ナレーション' }
  return job.source_video_id === null ? { en: 'Create', ja: '作成' } : { en: 'Edit', ja: '修正' }
}

// 秒数を「45秒」「2分5秒」の形にする
export function formatElapsed(seconds: number): Localized {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0 ? { en: `${minutes}m ${rest}s`, ja: `${minutes}分${rest}秒` } : { en: `${rest}s`, ja: `${rest}秒` }
}

// タスクを依頼した日時を、表示言語に合わせた短い日付と時刻にする（例: 2026/11/30 19:07）
export function formatCreatedAt(createdAt: string, intl: string): string {
  return new Date(createdAt).toLocaleString(intl, { dateStyle: 'short', timeStyle: 'short' })
}

// 実行中のタスクの数
export function countRunning(jobs: Job[]): number {
  return jobs.filter((job) => job.status === 'running').length
}

// 終わったタスクでできた動画のID（取り込みとナレーションのタスクは、動画ではなく素材を作るので含まない）
export function finishedVideoIds(jobs: Job[]): string[] {
  return jobs.flatMap((job) => ('video' in job && job.video ? [job.video.id] : []))
}

// 一覧の中の1件を新しい内容に入れ替える。一覧に無ければ先頭に足す
export function upsertJob(jobs: Job[], job: Job): Job[] {
  return jobs.some((j) => j.id === job.id) ? jobs.map((j) => (j.id === job.id ? job : j)) : [job, ...jobs]
}
