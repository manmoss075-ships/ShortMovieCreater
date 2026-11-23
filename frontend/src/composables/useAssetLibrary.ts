import { ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { Asset } from '../types/api.ts'
import { useAssets } from './useAssets.ts'

// 保存してある素材（アップロードしたもの、YouTubeから取り込んだもの）の一覧。新しい順。
// 参考に選ぶ・外すは、作成のページと同じ選択（useAssets）を変える
export function useAssetLibrary() {
  const library = ref<Asset[]>([])
  const loading = ref(false)
  const error = ref('')
  const { assets: selected, addAsset, removeAsset } = useAssets()

  async function reload() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/assets')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '素材の一覧')
        return
      }
      library.value = body as Asset[]
    } catch {
      error.value = 'バックエンドに接続できません。'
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
    if (!addAsset(asset)) error.value = '参考にできる素材は上限に達しています。作成のページでどれかを外してください。'
  }

  return { library, loading, error, reload, referenceNumber, select, unselect: removeAsset }
}
