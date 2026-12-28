import { ref, watch } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { ASSET_KIND_LABELS, formatSavedAt } from '../modules/asset.ts'
import { deletedMessage, putByDate } from '../modules/undo.ts'
import type { Asset } from '../types/api.ts'
import { useAssets } from './useAssets.ts'
import { useLocale } from './useLocale.ts'
import { useUndoNotice } from './useUndoNotice.ts'
import { useYoutubeWorkspace } from './useYoutubeWorkspace.ts'

// 最後に名前を変えた素材。ほかの画面で開いたままの一覧（Movie など）にも新しい名前を出すため、関数の外に1つだけ持つ
const renamed = ref<Asset | null>(null)
// 最後に削除した素材。削除は素材の画面だけで行うので、ほかの画面で開いたままの一覧からも外す
const removed = ref<Asset | null>(null)
// 最後に元に戻した素材。ほかの画面で開いたままの一覧にも、もとの位置に出す
const restored = ref<Asset | null>(null)
// 削除した・元に戻した回数。古い応答で新しい一覧を上書きしないために使う
let edits = 0

// 保存してある素材（アップロードしたもの、YouTubeから取り込んだもの）の一覧。新しい順。
// 参考に選ぶ・外すは、作成のページと同じ選択（useAssets）を変える
export function useAssetLibrary() {
  const library = ref<Asset[]>([])
  const loading = ref(false)
  const error = ref('')
  const { assets: selected, addAsset, removeAsset, setAssets } = useAssets()
  const { target, currentTarget, clearVideo } = useYoutubeWorkspace()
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

  async function reload() {
    const editsBefore = edits
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/assets')
      const body: unknown = await res.json().catch(() => null)
      // 待っている間に削除した・元に戻したなら、この応答には入っていないかもしれないので読み直す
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

  // 参考に選んでいたり、縦型にする動画に選んでいたりしたら、その選択を外す。返す関数は、外した選択を元に戻す。
  // 外したあとに参考や縦型にする動画を選び直していたら、それを残して、元には戻さない
  function deselect(asset: Asset): () => void {
    const before = selected.value
    const wasSelected = referenceNumber(asset) > 0
    if (wasSelected) removeAsset(asset.id)
    const after = selected.value
    const opened = target.value?.asset.id === asset.id ? currentTarget() : null
    if (opened) clearVideo()
    return () => {
      if (wasSelected && selected.value === after) setAssets(before)
      if (opened && !target.value) target.value = opened
    }
  }

  // 素材を削除する。画面から見えなくなり（ファイルはバックエンドのごみ箱へ移る）、すぐなら知らせから元に戻せる。
  // 選んでいたら選択も外し、元に戻したら選び直す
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
      const reselect = deselect(asset)
      // 名前の無いものは、どれのことか分かるよう保存した日時を出す
      const name = asset.title || asset.filename || formatSavedAt(asset.created_at)
      show(deletedMessage(ASSET_KIND_LABELS[asset.kind], name), {
        undo: () =>
          restoreItem<Asset>(`/api/assets/${asset.id}`, (item) => {
            edits++
            restored.value = item
            reselect()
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
    referenceNumber,
    select,
    unselect: removeAsset,
    rename,
    remove: (asset: Asset) => oneByOne(() => remove(asset)),
  }
}
