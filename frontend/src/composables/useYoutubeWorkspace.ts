import { ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { Asset } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'

// 縦型にする動画と、縦型のフォームの初期値（タイトル・アーティスト名）
export type LayoutTarget = { asset: Asset; title: string; artist: string }

// 「Vertical」の画面の状態。タブを切り替えても残るよう、関数の外に1つだけ持つ
const target = ref<LayoutTarget | null>(null)
// アップロードの途中か、と、できなかった理由
const uploading = ref(false)
const uploadError = ref('')

const { jobs } = useJobs()

// この動画を縦型にする（編集画面に移る）。フォームの初期値は、素材に残したもとの動画のタイトルとチャンネル名。
// 無ければ、その動画を取り込んだタスクの記録（残っていれば）から取る
function useVideo(asset: Asset) {
  const imported = jobs.value.find((job) => job.kind === 'youtube_import' && job.asset?.id === asset.id)
  const known = imported?.kind === 'youtube_import' ? imported : null
  target.value = { asset, title: asset.title || known?.title || '', artist: asset.artist || known?.channel || '' }
  // 編集画面は、ページの上から見せる
  window.scrollTo({ top: 0 })
}

function clearVideo() {
  target.value = null
}

// 画像か動画をアップロードして素材として残し、そのまま縦型にする（編集画面に移る）
async function uploadAndUse(file: File, t: ReturnType<typeof useLocale>['t']) {
  uploadError.value = ''
  if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
    uploadError.value = t({ en: `${file.name}: choose an image or a video.`, ja: `${file.name}: 画像か動画を選んでください。` })
    return
  }
  uploading.value = true
  try {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/assets', { method: 'POST', body: form })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      uploadError.value = `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the file', ja: 'ファイル' }))}`
      return
    }
    useVideo(body as Asset)
  } catch {
    uploadError.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
  } finally {
    uploading.value = false
  }
}

// 「Vertical」の画面で、取り込み済みの動画から選んで縦型にする動画
export function useYoutubeWorkspace() {
  const { t } = useLocale()
  return { target, useVideo, clearVideo, uploading, uploadError, upload: (file: File) => uploadAndUse(file, t) }
}
