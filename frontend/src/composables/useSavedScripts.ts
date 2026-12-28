import { ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { Asset, SavedScript } from '../types/api.ts'
import { useLocale } from './useLocale.ts'

// 保存してある台本の一覧。新しい順。
// 台本の画面（保存・開き直す・削除）と AI Video の画面（選んで動画にする）が同じ一覧を見るので、関数の外に1つだけ持つ
const scripts = ref<SavedScript[]>([])
const loading = ref(false)
const error = ref('')
const { t } = useLocale()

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
    error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
  } finally {
    loading.value = false
  }
}

// 保存した（上書きした）台本を、一覧の先頭に置く
function put(saved: SavedScript) {
  scripts.value = [saved, ...scripts.value.filter((item) => item.id !== saved.id)]
}

// 一覧から消す（ファイルはバックエンドのごみ箱へ移る）。消せたら true
async function remove(id: string): Promise<boolean> {
  error.value = ''
  try {
    const res = await fetch(`/api/saved-scripts/${id}`, { method: 'DELETE' })
    if (!res.ok && res.status !== 404) {
      const body: unknown = await res.json().catch(() => null)
      error.value = t(errorMessage(body, res.status, { en: 'Deleting the script', ja: '台本の削除' }))
      return false
    }
    scripts.value = scripts.value.filter((item) => item.id !== id)
    return true
  } catch {
    error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    return false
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
  return { scripts, loading, error, reload, put, remove, assetsOf }
}
