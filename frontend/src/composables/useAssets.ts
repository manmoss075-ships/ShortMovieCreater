import { ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { MAX_ASSETS } from '../modules/asset.ts'
import type { Asset } from '../types/api.ts'
import { useLocale } from './useLocale.ts'

// 参考にする素材の一覧。並び順が「参考1」「参考2」…の番号になる。
// 台本のフォームと動画のフォームが同じ一覧を送るので、関数の外に1つだけ持つ
// （台本の「参考1」と、動画を作るAIに渡る1つ目の素材が、必ず同じものになる）
const assets = ref<Asset[]>([])
const uploading = ref(false)
const error = ref('')
const { t } = useLocale()

// 選ばれたファイルを1つずつアップロードして、一覧の後ろに足す
async function addFiles(files: File[]) {
  error.value = ''
  uploading.value = true
  try {
    for (const file of files) {
      if (assets.value.length >= MAX_ASSETS) {
        error.value = t({ en: `You can add up to ${MAX_ASSETS} assets.`, ja: `素材は${MAX_ASSETS}点までです。` })
        return
      }
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/assets', { method: 'POST', body: form })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the asset', ja: '素材' }))}`
        return
      }
      assets.value = [...assets.value, body as Asset]
    }
  } catch {
    error.value = t(CANNOT_CONNECT)
  } finally {
    uploading.value = false
  }
}

// 保存済みの素材（YouTubeから取り込んだものなど）を、一覧の後ろに足して選択済みにする。
// 上限に達していて足せなければ false
function addAsset(asset: Asset): boolean {
  if (assets.value.some((a) => a.id === asset.id)) return true
  if (assets.value.length >= MAX_ASSETS) return false
  assets.value = [...assets.value, asset]
  return true
}

// 一覧から外す。後ろの素材の番号は1つずつ繰り上がる
function removeAsset(id: string) {
  assets.value = assets.value.filter((asset) => asset.id !== id)
}

// 選んである素材を、まるごと入れ替える（保存した台本を開き直したとき）
function setAssets(list: Asset[]) {
  assets.value = [...list]
}

// 依頼に付ける素材のID（番号順）
function assetIds(): string[] {
  return assets.value.map((asset) => asset.id)
}

// list のうち、もう無い（消された）素材。ブラウザーに残した書きかけを戻したときに確かめる。
// 一覧を読めなければ、無くなったか分からないので空を返す
export async function findMissingAssets(list: Asset[]): Promise<Asset[]> {
  if (list.length === 0) return []
  try {
    const res = await fetch('/api/assets')
    if (!res.ok) return []
    const library = (await res.json()) as Asset[]
    return list.filter((asset) => !library.some((item) => item.id === asset.id))
  } catch {
    return []
  }
}

// 成果物（台本・動画）を作るときに参考にする素材
export function useAssets() {
  return { assets, uploading, error, addFiles, addAsset, removeAsset, setAssets, assetIds }
}
