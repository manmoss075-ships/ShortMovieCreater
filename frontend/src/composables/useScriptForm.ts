import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { emptyScene, scriptProblem, totalSeconds as sumSeconds } from '../modules/script.ts'
import { MAX_SECONDS } from '../modules/video.ts'
import type { Script } from '../types/api.ts'
import { useAssets } from './useAssets.ts'
import { useLocale } from './useLocale.ts'

// 台本作成フォームの入力値と、台本を作る・手で直す・AIに書き直してもらう処理
export function useScriptForm() {
  const { t } = useLocale()
  const theme = ref('')
  // 初期値は、1回で動画にできる上限
  const durationSeconds = ref(MAX_SECONDS)
  const instructions = ref('')

  // 進行中の依頼。'create' は新しく作る、'revise' は今の台本の書き直し
  const busy = ref<'create' | 'revise' | null>(null)
  const error = ref('')
  // error が出た依頼の種類。エラーを、押したボタンの近くに出すために持つ
  const errorIn = ref<'create' | 'revise'>('create')
  // 今の台本。画面の欄で直接書き換える
  const script = ref<Script | null>(null)
  // 今の台本をAIにどう直してもらうかの指示（入力中のもの）
  const revision = ref('')
  // この台本にこれまで出した指示。新しく作り直すと空に戻る。空文字は、指示なしで別の案を頼んだもの
  const revisionHistory = ref<string[]>([])
  const { assetIds } = useAssets()

  const totalSeconds = computed(() => (script.value ? sumSeconds(script.value) : 0))
  // 手で直した台本をAIに渡せない理由。渡せるなら null。表示するときに t() で今の言語にする
  const problem = computed(() => (script.value ? scriptProblem(script.value) : null))

  // 台本を依頼する。current を渡すと、その台本の書き直しになる。台本を受け取れたら true
  async function request(mode: 'create' | 'revise', current: Script | null, revisionText: string) {
    busy.value = mode
    error.value = ''
    errorIn.value = mode
    try {
      const res = await fetch('/api/scripts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: theme.value,
          duration_seconds: durationSeconds.value,
          instructions: instructions.value,
          current_script: current,
          revision_instructions: revisionText,
          asset_ids: assetIds(),
        }),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Writing the script', ja: '台本' }))
        return false
      }
      script.value = body as Script
      return true
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
      return false
    } finally {
      busy.value = null
    }
  }

  // 入力した条件で、台本を新しく作る
  async function submit() {
    if (await request('create', null, '')) {
      revision.value = ''
      revisionHistory.value = []
    }
  }

  // 今の台本（手で直した内容を含む）をAIに渡して書き直してもらう。
  // 指示が空なら、同じ条件で別の案を作ってもらう
  async function revise() {
    if (!script.value || problem.value) return
    const text = revision.value.trim()
    if (await request('revise', script.value, text)) {
      revisionHistory.value.push(text)
      revision.value = ''
    }
  }

  // index 番目の場面の後ろに、空の場面を足す
  function addScene(index: number) {
    script.value?.scenes.splice(index + 1, 0, emptyScene())
  }

  function removeScene(index: number) {
    script.value?.scenes.splice(index, 1)
  }

  return {
    theme,
    durationSeconds,
    instructions,
    busy,
    error,
    errorIn,
    script,
    revision,
    revisionHistory,
    totalSeconds,
    problem,
    submit,
    revise,
    addScene,
    removeScene,
  }
}
