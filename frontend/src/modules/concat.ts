import type { Asset, ConcatTransition, Job, Video } from '../types/api.ts'
import type { Localized } from './i18n.ts'
import { kindLabel } from './job.ts'

// 1回でつなげられる動画・画像の数。バックエンドの MIN_CONCAT_VIDEOS・MAX_CONCAT_VIDEOS と同じ値。
// 1本だけでも、音声を重ねたり、画像を動画にしたりできる
export const MIN_CONCAT_VIDEOS = 1
export const MAX_CONCAT_VIDEOS = 20

// 画像を出す長さ（秒）。バックエンドの MIN_IMAGE_SECONDS・MAX_IMAGE_SECONDS・DEFAULT_IMAGE_SECONDS と同じ値
export const MIN_IMAGE_SECONDS = 0.5
export const MAX_IMAGE_SECONDS = 60
export const DEFAULT_IMAGE_SECONDS = 3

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

// つなげる順番に並べた1本。作ってある動画（video）か、素材の画像・動画（asset）。
// 同じものを2回並べられるよう、並びの中で見分ける key を持つ。画像は imageSeconds 秒だけ出す
export type ConcatItem =
  | { key: number; type: 'video'; title: string; video: Video }
  | { key: number; type: 'asset'; title: string; asset: Asset; imageSeconds: number }

// 素材を並びの1本にする。title は並びに出す名前（呼ぶ側で、assetName() を今の言語にしたもの）
export function assetItem(key: number, asset: Asset, title: string): ConcatItem {
  return { key, type: 'asset', title, asset, imageSeconds: DEFAULT_IMAGE_SECONDS }
}

// 並びの中の何番目に入っているか（1から）を、選んでいる印の文字にする（「1」、2回入れていれば「1・3」）。
// どれも入っていなければ空
function orderLabel(items: ConcatItem[], matches: (item: ConcatItem) => boolean): string {
  return items.flatMap((item, index) => (matches(item) ? [String(index + 1)] : [])).join('・')
}

// 作ってある動画が並びの何番目に入っているかの印
export function videoOrderLabel(items: ConcatItem[], videoId: string): string {
  return orderLabel(items, (item) => item.type === 'video' && item.video.id === videoId)
}

// 素材ごとの、並びの何番目に入っているかの印。並びに入っている素材だけを持つ
export function assetOrderLabels(items: ConcatItem[]): Record<string, string> {
  const labels: Record<string, string> = {}
  for (const item of items) {
    if (item.type === 'asset') labels[item.asset.id] ??= orderLabel(items, (i) => i.type === 'asset' && i.asset.id === item.asset.id)
  }
  return labels
}

// 依頼（POST /api/videos/concat）の clips に送る形にする
export function concatClips(items: ConcatItem[]) {
  return items.map((item) =>
    item.type === 'video'
      ? { video_id: item.video.id }
      : { asset_id: item.asset.id, image_seconds: clampImageSeconds(item.imageSeconds) },
  )
}

// 画像を出す長さを、受け付ける範囲に収める。数でなければ既定値
export function clampImageSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_IMAGE_SECONDS
  return Math.min(Math.max(seconds, MIN_IMAGE_SECONDS), MAX_IMAGE_SECONDS)
}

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
      en: 'Add at least one video or image.',
      ja: '動画か画像を1つ以上追加してください。',
    }
  }
  if (count > MAX_CONCAT_VIDEOS) {
    return { en: `You can merge up to ${MAX_CONCAT_VIDEOS} videos at a time.`, ja: `一度につなげられるのは${MAX_CONCAT_VIDEOS}本までです。` }
  }
  return null
}
