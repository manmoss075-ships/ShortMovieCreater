import { computed, ref, watch } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { emptyScene, scriptProblem, totalSeconds as sumSeconds } from '../modules/script.ts'
import { MAX_SECONDS } from '../modules/video.ts'
import type { SavedScript, SavedScriptInput, Script } from '../types/api.ts'
import { useAssets } from './useAssets.ts'
import { useLocale } from './useLocale.ts'
import { useSavedScripts } from './useSavedScripts.ts'

// 台本の画面の入力値。AI Video の画面から「この台本を直す」で開き直せるよう、関数の外に1つだけ持つ
const theme = ref('')
// 初期値は、1回で動画にできる上限
const durationSeconds = ref(MAX_SECONDS)
const instructions = ref('')

// 進行中の依頼。'create' は新しく作る、'revise' は今の台本の書き直し、'save' は保存
const busy = ref<'create' | 'revise' | 'save' | null>(null)
const error = ref('')
// error が出た依頼の種類。エラーを、押したボタンの近くに出すために持つ
const errorIn = ref<'create' | 'revise' | 'save'>('create')
// 今の台本。画面の欄で直接書き換える
const script = ref<Script | null>(null)
// 今の台本をAIにどう直してもらうかの指示（入力中のもの）
const revision = ref('')
// この台本にこれまで出した指示。新しく作り直すと空に戻る。空文字は、指示なしで別の案を頼んだもの
const revisionHistory = ref<string[]>([])
// 今の台本を保存してあれば、そのID。上書き保存に使う。まだ保存していなければ null
const savedId = ref<string | null>(null)
// 最後に保存（開き直し）してから、台本を書き換えていないか
const saved = ref(false)

// 台本か参考素材を変えたら、保存していない状態にする。保存・開き直しの直後に戻せるよう、変えたその場で動かす
watch([script, useAssets().assets], () => (saved.value = false), { deep: true, flush: 'sync' })

// 台本の画面の入力値と、台本を作る・手で直す・AIに書き直してもらう・保存する処理
export function useScriptForm() {
  const { t } = useLocale()
  const { assetIds, setAssets } = useAssets()
  const { put, assetsOf } = useSavedScripts()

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

  // 入力した条件で、台本を新しく作る。前の台本とは別の台本として保存する
  async function submit() {
    if (await request('create', null, '')) {
      revision.value = ''
      revisionHistory.value = []
      savedId.value = null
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

  // 今の台本を保存する。保存してある台本なら上書きし、asNew なら別の台本として保存する
  async function save(asNew = false) {
    if (!script.value) return
    busy.value = 'save'
    error.value = ''
    errorIn.value = 'save'
    const content: SavedScriptInput = {
      script: script.value,
      theme: theme.value,
      duration_seconds: durationSeconds.value,
      instructions: instructions.value,
      asset_ids: assetIds(),
    }
    const id = asNew ? null : savedId.value
    try {
      const res = await fetch(id ? `/api/saved-scripts/${id}` : '/api/saved-scripts', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(content),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Saving the script', ja: '台本の保存' }))
        return
      }
      const result = body as SavedScript
      put(result)
      savedId.value = result.id
      saved.value = true
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    } finally {
      busy.value = null
    }
  }

  // 保存してある台本を開き直す。作ったときの条件と参考素材も戻す
  async function open(item: SavedScript) {
    error.value = ''
    // 参考素材を先に読む（読めなかった素材は外して、そのことを伝える）
    let notice = ''
    try {
      const { assets: found, missing } = await assetsOf(item.asset_ids)
      setAssets(found)
      if (missing > 0) {
        notice = t({
          en: `${missing} reference ${missing === 1 ? 'asset was' : 'assets were'} deleted, so ${missing === 1 ? 'it was' : 'they were'} removed from the references.`,
          ja: `参考素材のうち${missing}点は削除されているため、参考から外しました。`,
        })
      }
    } catch {
      setAssets([])
      notice = t({ en: 'Could not load the reference assets.', ja: '参考素材を読み込めませんでした。' })
    }
    theme.value = item.theme
    durationSeconds.value = item.duration_seconds
    instructions.value = item.instructions
    revision.value = ''
    revisionHistory.value = []
    // 画面で書き換えても保存したものが変わらないよう、写しを開く
    script.value = structuredClone(item.script)
    savedId.value = item.id
    // 外した素材があれば、保存し直すまで保存していない状態にしておく
    saved.value = notice === ''
    errorIn.value = 'save'
    error.value = notice
  }

  // 保存してある台本が消されたら、今開いている台本は新しい台本として扱う
  function forget(id: string) {
    if (savedId.value === id) {
      savedId.value = null
      saved.value = false
    }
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
    savedId,
    saved,
    totalSeconds,
    problem,
    submit,
    revise,
    addScene,
    removeScene,
    save,
    open,
    forget,
  }
}
