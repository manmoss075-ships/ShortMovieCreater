import { ref, watch } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Asset } from '../types/api.ts'
import { useAssets } from './useAssets.ts'
import { useLocale } from './useLocale.ts'
import { useYoutubeWorkspace } from './useYoutubeWorkspace.ts'

// 最後に名前を変えた素材。ほかの画面で開いたままの一覧（Movie など）にも新しい名前を出すため、関数の外に1つだけ持つ
const renamed = ref<Asset | null>(null)
// 最後に削除した素材。削除は素材の画面だけで行うので、ほかの画面で開いたままの一覧からも外す
const removed = ref<Asset | null>(null)

// 保存してある素材（アップロードしたもの、YouTubeから取り込んだもの）の一覧。新しい順。
// 参考に選ぶ・外すは、作成のページと同じ選択（useAssets）を変える
export function useAssetLibrary() {
  const library = ref<Asset[]>([])
  const loading = ref(false)
  const error = ref('')
  const { assets: selected, addAsset, removeAsset } = useAssets()
  const { target, clearVideo } = useYoutubeWorkspace()
  const { t } = useLocale()

  watch(renamed, (asset) => {
    if (asset) library.value = library.value.map((a) => (a.id === asset.id ? asset : a))
  })

  watch(removed, (asset) => {
    if (asset) library.value = library.value.filter((a) => a.id !== asset.id)
  })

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
      error.value = t(CANNOT_CONNECT)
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

  // 素材に名前を付ける。空なら名前を消し、ファイル名の表示に戻す。変えられなければ、理由を出して false
  async function rename(asset: Asset, title: string): Promise<boolean> {
    error.value = ''
    try {
      const res = await fetch(`/api/assets/${asset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Renaming the asset', ja: '素材の名前' }))
        return false
      }
      renamed.value = body as Asset
      return true
    } catch {
      error.value = t(CANNOT_CONNECT)
      return false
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
      removed.value = { ...asset }
      removeAsset(asset.id)
      if (target.value?.asset.id === asset.id) clearVideo()
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  return { library, loading, error, reload, referenceNumber, select, unselect: removeAsset, rename, remove }
}
