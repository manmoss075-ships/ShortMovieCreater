import { computed, ref, watch } from 'vue'
import { scriptProblem } from '../modules/script.ts'
import type { Asset, SavedScript } from '../types/api.ts'
import { useLocale } from './useLocale.ts'
import { useSavedScripts } from './useSavedScripts.ts'

// AI Video の画面で選んでいる台本のID。台本の画面の「AI Video で動画にする」からも選ぶので、関数の外に1つだけ持つ
const selectedId = ref<string | null>(null)
// 選んでいる台本の参考素材（番号順）。消された素材は外してある
const assets = ref<Asset[]>([])
// 外した（消されていた）素材の数
const missing = ref(0)
const assetError = ref('')
// 素材の読み込みの回数。台本を続けて選び替えたとき、前の読み込みの結果で上書きしないために使う
let loads = 0

const { scripts, assetsOf } = useSavedScripts()
const { t } = useLocale()

// 選んでいる台本。一覧に無ければ（消されたなど）null
const selected = computed<SavedScript | null>(() => scripts.value.find((item) => item.id === selectedId.value) ?? null)

// 選んだ台本の参考素材を読む。台本を上書き保存して素材が変わったときも読み直す
watch(
  () => selected.value?.asset_ids.join(',') ?? '',
  async () => {
    const ids = selected.value?.asset_ids ?? []
    const load = ++loads
    assetError.value = ''
    try {
      const result = await assetsOf(ids)
      if (load !== loads) return
      assets.value = result.assets
      missing.value = result.missing
    } catch {
      if (load !== loads) return
      assets.value = []
      missing.value = 0
      assetError.value = t({ en: 'Could not load the reference assets.', ja: '参考素材を読み込めませんでした。' })
    }
  },
)

// 保存した台本を選んで、動画にする
export function useAiVideo() {
  // 台本をAIに渡せない理由。渡せるなら null。表示するときに t() で今の言語にする
  const problem = computed(() => (selected.value ? scriptProblem(selected.value.script) : null))

  function select(id: string | null) {
    selectedId.value = id
  }

  return { selectedId, selected, assets, missing, assetError, problem, select }
}
