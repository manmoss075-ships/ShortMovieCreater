import { ref, watch } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { ASSET_KIND_LABELS, formatSavedAt } from '../modules/asset.ts'
import { deletedMessage, putByDate } from '../modules/undo.ts'
import type { Asset } from '../types/api.ts'
import { useLocale } from './useLocale.ts'
import { useUndoNotice } from './useUndoNotice.ts'

// 最後に名前を変えた素材。ほかの画面で開いたままの一覧（作品など）にも新しい名前を出すため、関数の外に1つだけ持つ
const renamed = ref<Asset | null>(null)
// 最後に削除した素材。削除は素材の画面だけで行うので、ほかの画面で開いたままの一覧からも外す
const removed = ref<Asset | null>(null)
// 最後に元に戻した素材。ほかの画面で開いたままの一覧にも、もとの位置に出す
const restored = ref<Asset | null>(null)
// 最後に足した素材（素材の画面に落としたファイルなど）
const added = ref<Asset | null>(null)
// 足した・削除した・元に戻した回数。古い応答で新しい一覧を上書きしないために使う
let edits = 0

// 保存したばかりの素材を、開いているどの一覧にも出す
export function addToLibrary(asset: Asset) {
  edits++
  added.value = asset
}

// 保存してある素材（アップロードしたもの、YouTubeから取り込んだものなど）の一覧。新しい順
export function useAssetLibrary() {
  const library = ref<Asset[]>([])
  const loading = ref(false)
  const error = ref('')
  const { show, restoreItem, oneByOne } = useUndoNotice()
  const { t } = useLocale()

  watch(renamed, (asset) => {
    if (asset) library.value = library.value.map((a) => (a.id === asset.id ? asset : a))
  })

  watch(removed, (asset) => {
    if (asset) library.value = library.value.filter((a) => a.id !== asset.id)
  })

  watch(restored, (asset) => {
    if (asset) library.value = putByDate(library.value, asset, (a) => a.created_at)
  })

  watch(added, (asset) => {
    if (asset) library.value = putByDate(library.value, asset, (a) => a.created_at)
  })

  async function reload() {
    const editsBefore = edits
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/assets')
      const body: unknown = await res.json().catch(() => null)
      // 待っている間に足した・削除した・元に戻したなら、この応答には入っていないかもしれないので読み直す
      if (editsBefore !== edits) {
        await reload()
        return
      }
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

  // 素材を削除する。画面から見えなくなり（ファイルはバックエンドのごみ箱へ移る）、すぐなら知らせから元に戻せる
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
      edits++
      removed.value = { ...asset }
      // 名前の無いものは、どれのことか分かるよう保存した日時を出す
      const name = asset.title || asset.filename || formatSavedAt(asset.created_at)
      show(deletedMessage(ASSET_KIND_LABELS[asset.kind], name), {
        undo: () =>
          restoreItem<Asset>(`/api/assets/${asset.id}`, (item) => {
            edits++
            restored.value = item
          }),
      })
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  return {
    library,
    loading,
    error,
    reload,
    rename,
    remove: (asset: Asset) => oneByOne(() => remove(asset)),
  }
}
