import { computed, onMounted, ref, watch } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import type { Asset } from '../types/api.ts'
import { useUndoNotice } from './useUndoNotice.ts'

// AIに見せる参考素材。並び順が「参考1」「参考2」…の番号になる

// list のうち、もう無い（消された）素材。一覧を読めなければ、無くなったか分からないので空を返す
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

// 選んである素材（assets）が、消されていないかを見る。
// 消されていても勝手には外さず、元に戻すか外すまで、頼めない理由（missingProblem）を返す
export function useReferences(assets: () => Asset[]) {
  const missing = ref<ReadonlySet<string>>(new Set())
  const { notice } = useUndoNotice()

  async function check() {
    const list = assets()
    const gone = await findMissingAssets(list)
    if (list === assets()) missing.value = new Set(gone.map((asset) => asset.id))
  }

  onMounted(check)
  // 選び直したときと、どこかで素材を消した・元に戻したとき（下の知らせが変わる）
  watch([assets, () => notice.value?.id], check)

  const missingProblem = computed<Localized | null>(() => {
    const index = assets().findIndex((asset) => missing.value.has(asset.id))
    if (index < 0) return null
    return {
      en: `Reference ${index + 1} was deleted. Remove it from the references.`,
      ja: `参考${index + 1}の素材は削除されています。参考から外してください。`,
    }
  })

  return { missing, missingProblem }
}
