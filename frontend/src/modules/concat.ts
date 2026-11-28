import type { ConcatTransition, Job, Video } from '../types/api.ts'
import type { Localized } from './i18n.ts'
import { kindLabel } from './job.ts'

// 1回でつなげられる動画の数。バックエンドの MIN_CONCAT_VIDEOS・MAX_CONCAT_VIDEOS と同じ値
export const MIN_CONCAT_VIDEOS = 2
export const MAX_CONCAT_VIDEOS = 20

// つなぎ目の効果の選択肢。系統ごとにまとめて並べる
export const CONCAT_TRANSITION_GROUPS: { label: Localized; options: { value: ConcatTransition; label: Localized }[] }[] = [
  { label: { en: 'None', ja: 'なし' }, options: [{ value: 'none', label: { en: 'Cut (no effect)', ja: 'カット（効果なし）' } }] },
  {
    label: { en: 'Fade', ja: 'フェード' },
    options: [
      { value: 'fade', label: { en: 'Crossfade', ja: 'クロスフェード' } },
      { value: 'fade_black', label: { en: 'Fade through black', ja: '黒を挟んでフェード' } },
      { value: 'fade_white', label: { en: 'Fade through white', ja: '白を挟んでフェード' } },
    ],
  },
  {
    label: { en: 'Slide', ja: 'スライド' },
    options: [
      { value: 'slide_left', label: { en: 'Slide (right to left)', ja: 'スライド（右から左へ）' } },
      { value: 'slide_right', label: { en: 'Slide (left to right)', ja: 'スライド（左から右へ）' } },
      { value: 'slide_up', label: { en: 'Slide (bottom to top)', ja: 'スライド（下から上へ）' } },
      { value: 'slide_down', label: { en: 'Slide (top to bottom)', ja: 'スライド（上から下へ）' } },
    ],
  },
  {
    label: { en: 'Dynamic', ja: '動きのある効果' },
    options: [
      { value: 'whip_pan', label: { en: 'Whip pan', ja: 'ホイップパン' } },
      { value: 'glitch', label: { en: 'Glitch', ja: 'グリッチ' } },
    ],
  },
]

// つなぎ目の効果の表示名
export function transitionLabel(transition: ConcatTransition): Localized {
  for (const group of CONCAT_TRANSITION_GROUPS) {
    const option = group.options.find((o) => o.value === transition)
    if (option) return option.label
  }
  return { en: transition, ja: transition }
}

// つなげる候補（できあがった動画）。どのタスクでできた動画かを添える
export type ConcatCandidate = { jobId: string; title: string; label: Localized; video: Video }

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

// 本数が足りない・多すぎるなら、送る前に理由を返す。問題なければ null
export function concatProblem(count: number): Localized | null {
  if (count < MIN_CONCAT_VIDEOS) {
    return {
      en: `Select at least ${MIN_CONCAT_VIDEOS} videos to merge.`,
      ja: `つなげるには、動画を${MIN_CONCAT_VIDEOS}本以上選んでください。`,
    }
  }
  if (count > MAX_CONCAT_VIDEOS) {
    return { en: `You can merge up to ${MAX_CONCAT_VIDEOS} videos at a time.`, ja: `一度につなげられるのは${MAX_CONCAT_VIDEOS}本までです。` }
  }
  return null
}
