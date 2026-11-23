import { ref } from 'vue'
import type { Asset } from '../types/api.ts'
import { useJobs } from './useJobs.ts'

// 縦型にする動画を、新しく YouTube から取り込むか、取り込み済み（backend/data/assets/ にある）の動画から選ぶか
export type VideoSource = 'new' | 'existing'

// 縦型にする動画と、縦型のフォームの初期値（タイトル・アーティスト名）
export type LayoutTarget = { asset: Asset; title: string; artist: string }

// YouTube のタブの状態。タブを切り替えても残るよう、関数の外に1つだけ持つ
const source = ref<VideoSource>('new')
const target = ref<LayoutTarget | null>(null)

const { jobs } = useJobs()

// この動画を縦型にする。タイトルなどが分からなければ、この画面で取り込んだときの記録から探す
function useVideo(asset: Asset, title?: string, artist?: string) {
  const imported = jobs.value.find((job) => job.kind === 'youtube_import' && job.asset?.id === asset.id)
  const known = imported?.kind === 'youtube_import' ? imported : null
  target.value = { asset, title: title ?? known?.title ?? '', artist: artist ?? known?.channel ?? '' }
}

function clearVideo() {
  target.value = null
}

// YouTube のタブ（取り込みと、縦型動画にする動画）
export function useYoutubeWorkspace() {
  return { source, target, useVideo, clearVideo }
}
