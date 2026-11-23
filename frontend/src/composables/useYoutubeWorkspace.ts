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

// この動画を縦型にする。フォームの初期値は、その動画を取り込んだタスクの記録（残っていれば）から取る
function useVideo(asset: Asset) {
  const imported = jobs.value.find((job) => job.kind === 'youtube_import' && job.asset?.id === asset.id)
  const known = imported?.kind === 'youtube_import' ? imported : null
  target.value = { asset, title: known?.title ?? '', artist: known?.channel ?? '' }
}

function clearVideo() {
  target.value = null
}

// 一覧のカードを押した。選んでいる動画なら外し、そうでなければその動画を縦型にする
function toggleVideo(asset: Asset) {
  if (target.value?.asset.id === asset.id) clearVideo()
  else useVideo(asset)
}

// YouTube のタブの状態（新しく取り込むか、取り込み済みの動画を縦型にするか）
export function useYoutubeWorkspace() {
  return { source, target, useVideo, clearVideo, toggleVideo }
}
