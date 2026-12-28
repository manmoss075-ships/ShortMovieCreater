import { ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { deletedMessage, putByDate } from '../modules/undo.ts'
import type { Asset, SavedScript } from '../types/api.ts'
import { useLocale } from './useLocale.ts'
import { useUndoNotice } from './useUndoNotice.ts'

// 保存してある台本の一覧。新しい順。
// 前に保存した台本から、作品を始めるのに使う。作品の一覧とその中の部品で同じものを見るので、関数の外に1つだけ持つ
const scripts = ref<SavedScript[]>([])
const loading = ref(false)
const error = ref('')
const { t } = useLocale()
const { show, restoreItem, oneByOne } = useUndoNotice()

async function reload() {
  loading.value = true
  error.value = ''
  try {
    const res = await fetch('/api/saved-scripts')
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      error.value = t(errorMessage(body, res.status, { en: 'Loading the saved scripts', ja: '保存した台本の一覧' }))
      return
    }
    scripts.value = body as SavedScript[]
  } catch {
    error.value = t(CANNOT_CONNECT)
  } finally {
    loading.value = false
  }
}

// 一覧から消す（ファイルはバックエンドのごみ箱へ移る）。すぐなら知らせから元に戻せる
async function remove(script: SavedScript) {
  const { id } = script
  error.value = ''
  try {
    const res = await fetch(`/api/saved-scripts/${id}`, { method: 'DELETE' })
    if (!res.ok && res.status !== 404) {
      const body: unknown = await res.json().catch(() => null)
      error.value = t(errorMessage(body, res.status, { en: 'Deleting the script', ja: '台本の削除' }))
      return
    }
    scripts.value = scripts.value.filter((item) => item.id !== id)
    show(deletedMessage({ en: 'Script', ja: '台本' }, script.script.title || { en: '(Untitled)', ja: '（タイトルなし）' }), {
      undo: () =>
        restoreItem<SavedScript>(`/api/saved-scripts/${id}`, (restored) => {
          scripts.value = putByDate(scripts.value, restored, (item) => item.updated_at)
        }),
    })
  } catch {
    error.value = t(CANNOT_CONNECT)
  }
}

// 保存した台本の参考素材を、IDの並び順のまま取り出す。
// 消された素材は飛ばし、その数を missing で返す
async function assetsOf(ids: string[]): Promise<{ assets: Asset[]; missing: number }> {
  if (ids.length === 0) return { assets: [], missing: 0 }
  const res = await fetch('/api/assets')
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const library = (await res.json()) as Asset[]
  const assets = ids.map((id) => library.find((asset) => asset.id === id)).filter((asset) => asset !== undefined)
  return { assets, missing: ids.length - assets.length }
}

// 保存してある台本
export function useSavedScripts() {
  return {
    scripts,
    loading,
    error,
    reload,
    remove: (script: SavedScript) => oneByOne(() => remove(script)),
    assetsOf,
  }
}
