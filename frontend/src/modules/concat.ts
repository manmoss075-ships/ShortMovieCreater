import type { Job, Video } from '../types/api.ts'
import { kindLabel } from './job.ts'

// 1回でつなげられる動画の数。バックエンドの MIN_CONCAT_VIDEOS・MAX_CONCAT_VIDEOS と同じ値
export const MIN_CONCAT_VIDEOS = 2
export const MAX_CONCAT_VIDEOS = 20

// つなげる候補（できあがった動画）。どのタスクでできた動画かを添える
export type ConcatCandidate = { jobId: string; title: string; label: string; video: Video }

// つなげる順番に並べた1本。同じ動画を2回並べられるよう、並びの中で見分ける key を持つ
export type ConcatItem = { key: number; title: string; video: Video }

// タスクの一覧から、つなげられる動画（終わったタスクでできた動画）を取り出す。
// YouTube から取り込んだだけの素材は、動画として仕上がっていないので含めない
export function concatCandidates(jobs: Job[]): ConcatCandidate[] {
  return jobs.flatMap((job) =>
    job.kind !== 'youtube_import' && job.status === 'done' && job.video
      ? [{ jobId: job.id, title: job.title, label: kindLabel(job), video: job.video }]
      : [],
  )
}

// 並びの index 番目を delta だけ動かした新しい並びを返す。端からはみ出すときは、そのまま返す
export function moveItem<T>(items: T[], index: number, delta: number): T[] {
  const to = index + delta
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return items
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item as T)
  return next
}

// 本数が足りない・多すぎるなら、送る前に理由を返す。問題なければ空文字
export function concatProblem(count: number): string {
  if (count < MIN_CONCAT_VIDEOS) return `つなげるには、動画を${MIN_CONCAT_VIDEOS}本以上選んでください。`
  if (count > MAX_CONCAT_VIDEOS) return `一度につなげられるのは${MAX_CONCAT_VIDEOS}本までです。`
  return ''
}
