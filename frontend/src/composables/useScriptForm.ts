import { computed, ref, toRaw, watch } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { assetName } from '../modules/asset.ts'
import type { Localized } from '../modules/i18n.ts'
import { emptyDetails } from '../modules/scenarioExample.ts'
import { emptyCharacter, emptyScene, scriptProblem, totalSeconds as sumSeconds } from '../modules/script.ts'
import { emptyScriptDraft, parseScriptDraft, type ScriptDraft, serializeScriptDraft } from '../modules/scriptDraft.ts'
import { MAX_SECONDS } from '../modules/video.ts'
import type { SavedScript, SavedScriptInput, Script, ScriptDetails, VideoOrientation } from '../types/api.ts'
import { findMissingAssets, useAssets } from './useAssets.ts'
import { type DraftFormat, isGone, keepDraft } from './useDraft.ts'
import { useLocale } from './useLocale.ts'
import { useSavedScripts } from './useSavedScripts.ts'

// 台本の画面の入力値。AI Video の画面から「この台本を直す」で開き直せるよう、関数の外に1つだけ持つ
const theme = ref('')
// 初期値は、1回で動画にできる上限
const durationSeconds = ref(MAX_SECONDS)
// 動画の向き。AIはこの向きの画面に合わせて場面の構図を書く
const orientation = ref<VideoOrientation>('vertical')
const instructions = ref('')
// 詳細設定（登場人物・背景・口調・映像の見た目・始まり・終わり方）。どれも任意
const details = ref<ScriptDetails>(emptyDetails())

// 進行中の依頼。'create' は新しく作る、'revise' は今の台本の書き直し、'scene' は1つの場面の作り直し、'save' は保存
const busy = ref<'create' | 'revise' | 'scene' | 'save' | null>(null)
const error = ref('')
// error が出た依頼の種類。エラーを、押したボタンの近くに出すために持つ
const errorIn = ref<'create' | 'revise' | 'scene' | 'save'>('create')
// 作り直しの欄を開いている場面の位置（0から）と、その指示。開いていなければ null
const sceneRevision = ref<{ index: number; text: string } | null>(null)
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
// 開いている台本を一覧から消したとき、その台本のID。元に戻したら、また上書き保存できるようにつなぎ直す
let forgottenId: string | null = null

// 台本・向き・参考素材を変えたら、保存していない状態にする。保存・開き直しの直後に戻せるよう、変えたその場で動かす
watch([script, orientation, useAssets().assets], () => (saved.value = false), { deep: true, flush: 'sync' })

// ---- 書きかけ（ブラウザーに残し、開いたときに戻す）

const SCRIPT_DRAFT: DraftFormat<ScriptDraft> = { key: 'scenario-draft', parse: parseScriptDraft, serialize: serializeScriptDraft }

function readDraft(): ScriptDraft {
  return {
    theme: theme.value,
    durationSeconds: durationSeconds.value,
    orientation: orientation.value,
    instructions: instructions.value,
    details: details.value,
    assets: useAssets().assets.value,
    script: script.value,
    savedId: savedId.value,
    revision: revision.value,
    revisionHistory: revisionHistory.value,
    // 欄を開いただけなら残さない
    sceneRevision: sceneRevision.value?.text ? sceneRevision.value : null,
  }
}

function writeDraft(next: ScriptDraft) {
  theme.value = next.theme
  durationSeconds.value = next.durationSeconds
  orientation.value = next.orientation
  instructions.value = next.instructions
  details.value = next.details
  useAssets().setAssets(next.assets)
  script.value = next.script
  savedId.value = next.savedId
  revision.value = next.revision
  revisionHistory.value = next.revisionHistory
  sceneRevision.value = next.sceneRevision
}

const draft = keepDraft(SCRIPT_DRAFT, readDraft, writeDraft)
// 書きかけを戻したとき、もう無かったので外した参考素材の名前
const missing = ref<Localized[]>([])

// 戻した参考素材と、直していた保存した台本が、まだあるか確かめる
async function checkDraft() {
  const id = savedId.value
  const { assets, removeAsset } = useAssets()
  const [gone, savedGone] = await Promise.all([
    findMissingAssets(assets.value),
    id === null ? false : isGone(`/api/saved-scripts/${id}`),
  ])
  // 確かめている間に外したものは、知らせない
  const removed = gone.filter((asset) => assets.value.some((item) => item.id === asset.id))
  for (const asset of removed) removeAsset(asset.id)
  missing.value = removed.map(assetName)
  // 消えていたら、新しい台本として保存する
  if (savedGone && savedId.value === id) savedId.value = null
}
if (draft.resumed.value) void checkDraft()

// 最初からにする。書きかけを捨てて、何も入力していない状態に戻す
function startOver() {
  writeDraft(emptyScriptDraft())
  missing.value = []
  error.value = ''
  draft.finish()
}

// 台本の画面の入力値と、台本を作る・手で直す・AIに書き直してもらう・保存する処理
export function useScriptForm() {
  const { t } = useLocale()
  const { assetIds, setAssets } = useAssets()
  const { put, assetsOf } = useSavedScripts()

  const totalSeconds = computed(() => (script.value ? sumSeconds(script.value) : 0))
  // 手で直した台本をAIに渡せない理由。渡せるなら null。表示するときに t() で今の言語にする
  const problem = computed(() => (script.value ? scriptProblem(script.value) : null))

  // 台本を依頼する。current を渡すと、その台本の書き直しになる。台本を受け取れたら true
  // sceneIndex を渡すと、その場面だけの作り直しになる（ほかの場面と秒数はバックエンドが今のまま残す）
  async function request(
    mode: 'create' | 'revise' | 'scene',
    current: Script | null,
    revisionText: string,
    sceneIndex: number | null = null,
  ) {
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
          orientation: orientation.value,
          instructions: instructions.value,
          details: details.value,
          current_script: current,
          revision_instructions: revisionText,
          scene_index: sceneIndex,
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
      error.value = t(CANNOT_CONNECT)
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
      sceneRevision.value = null
      savedId.value = null
      forgottenId = null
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

  // index 番目の場面だけを、AIに作り直してもらう。指示（sceneRevision の text）が空なら、同じ条件で別の案にする
  async function reviseScene(index: number) {
    if (!script.value || problem.value) return
    const text = sceneRevision.value?.index === index ? sceneRevision.value.text.trim() : ''
    if (await request('scene', script.value, text, index)) sceneRevision.value = null
  }

  // 場面の作り直しの欄を開く・閉じる
  function toggleSceneRevision(index: number) {
    sceneRevision.value = sceneRevision.value?.index === index ? null : { index, text: '' }
  }

  // 人物の共通設定を足す・消す
  function addCharacter() {
    script.value?.characters.push(emptyCharacter())
  }

  function removeCharacter(index: number) {
    script.value?.characters.splice(index, 1)
  }

  // index 番目の場面の後ろに、空の場面を足す
  function addScene(index: number) {
    script.value?.scenes.splice(index + 1, 0, emptyScene())
    // 場面の位置がずれるので、作り直しの欄は閉じる
    sceneRevision.value = null
  }

  function removeScene(index: number) {
    script.value?.scenes.splice(index, 1)
    sceneRevision.value = null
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
      orientation: orientation.value,
      instructions: instructions.value,
      details: { ...details.value },
      asset_ids: assetIds(),
    }
    const id = asNew ? null : savedId.value
    const sent = draft.text.value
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
      // 保存が済んだので、書きかけは消す（待っている間に変えていれば、その続きとして残す）
      const unchanged = draft.text.value === sent
      savedId.value = result.id
      saved.value = true
      if (unchanged) draft.finish()
    } catch {
      error.value = t(CANNOT_CONNECT)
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
    orientation.value = item.orientation
    instructions.value = item.instructions
    // 前に保存した台本には詳細設定が無いことがあるので、空の項目で埋める
    details.value = { ...emptyDetails(), ...item.details }
    revision.value = ''
    revisionHistory.value = []
    sceneRevision.value = null
    // 画面で書き換えても保存したものが変わらないよう、写しを開く
    // 一覧の台本は Vue の reactive な Proxy で、そのままでは structuredClone できないので、もとの値から写す
    script.value = structuredClone(toRaw(item.script))
    savedId.value = item.id
    // 外した素材があれば、保存し直すまで保存していない状態にしておく
    saved.value = notice === ''
    errorIn.value = 'save'
    error.value = notice
    // 開いただけのものは、書きかけとして残さない
    missing.value = []
    draft.finish()
  }

  // 保存してある台本が消されたら、今開いている台本は新しい台本として扱う
  function forget(id: string) {
    if (savedId.value === id) {
      // 開いただけで直していなければ、消したものが書きかけとして戻ってこないようにする
      const untouched = !draft.hasContent()
      savedId.value = null
      saved.value = false
      forgottenId = id
      if (untouched) draft.finish()
    }
  }

  // 消された台本が元に戻ったら、開いている台本をつなぎ直す。
  // その間に別の台本として保存した・別の台本を開いた・新しく作ったなら、何もしない
  function relink(item: SavedScript) {
    if (!script.value || savedId.value !== null || forgottenId !== item.id) return
    // 消す前から直していなければ、つなぎ直しただけのものを書きかけとして残さない
    const untouched = !draft.hasContent()
    savedId.value = item.id
    saved.value =
      JSON.stringify(script.value) === JSON.stringify(item.script) &&
      orientation.value === item.orientation &&
      assetIds().join() === item.asset_ids.join()
    if (untouched) draft.finish()
  }

  return {
    theme,
    durationSeconds,
    orientation,
    instructions,
    details,
    busy,
    error,
    errorIn,
    script,
    revision,
    revisionHistory,
    sceneRevision,
    savedId,
    saved,
    draft,
    missing,
    startOver,
    totalSeconds,
    problem,
    submit,
    revise,
    reviseScene,
    toggleSceneRevision,
    addCharacter,
    removeCharacter,
    addScene,
    removeScene,
    save,
    open,
    forget,
    relink,
  }
}
