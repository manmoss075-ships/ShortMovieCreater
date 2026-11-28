import { ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { Asset } from '../types/api.ts'
import { useAssets } from './useAssets.ts'
import { useLocale } from './useLocale.ts'
import { useYoutubeWorkspace } from './useYoutubeWorkspace.ts'

// 保存してある素材（アップロードしたもの、YouTubeから取り込んだもの）の一覧。新しい順。
// 参考に選ぶ・外すは、作成のページと同じ選択（useAssets）を変える
export function useAssetLibrary() {
  const library = ref<Asset[]>([])
  const loading = ref(false)
  const error = ref('')
  const { assets: selected, addAsset, removeAsset } = useAssets()
  const { target, clearVideo } = useYoutubeWorkspace()
  const { t } = useLocale()

  async function reload() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/assets')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Loading the asset list', ja: '素材の一覧' }))
        return
      }
      library.value = body as Asset[]
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    } finally {
      loading.value = false
    }
  }

  // 参考に選んでいれば、その番号（1から）。選んでいなければ 0
  function referenceNumber(asset: Asset): number {
    return selected.value.findIndex((a) => a.id === asset.id) + 1
  }

  // 参考に選ぶ。上限に達していれば、理由を出して選ばない
  function select(asset: Asset) {
    error.value = ''
    if (!addAsset(asset)) {
      error.value = t({
        en: 'You have reached the maximum number of reference assets. Remove one from the references first.',
        ja: '参考にできる素材は上限に達しています。どれかを参考から外してください。',
      })
    }
  }

  // 素材を削除する。画面から見えなくなる（ファイルはバックエンドの backend/data/trash/assets/ に移る）。
  // 参考に選んでいたり、縦型にする動画に選んでいたりしたら、その選択も外す
  async function remove(asset: Asset) {
    error.value = ''
    try {
      const res = await fetch(`/api/assets/${asset.id}`, { method: 'DELETE' })
      // 404 は、もう無い（ほかの画面で消した）ということなので、消せたものとして扱う
      if (!res.ok && res.status !== 404) {
        const body: unknown = await res.json().catch(() => null)
        error.value = t(errorMessage(body, res.status, { en: 'Deleting the asset', ja: '素材の削除' }))
        return
      }
      library.value = library.value.filter((a) => a.id !== asset.id)
      removeAsset(asset.id)
      if (target.value?.asset.id === asset.id) clearVideo()
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    }
  }

  return { library, loading, error, reload, referenceNumber, select, unselect: removeAsset, remove }
}
