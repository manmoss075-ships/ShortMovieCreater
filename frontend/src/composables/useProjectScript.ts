import { computed, ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import { projectOfText, projectText } from '../modules/project.ts'
import { movieScenes, newProjectScript, parseProjectScript, type ProjectScript, videoProblem } from '../modules/projectAi.ts'
import type { Script } from '../types/api.ts'
import type { AiReason } from './useAiConfirm.ts'
import { useMovieEditor } from './useMovieEditor.ts'
import { askMovie } from './useProjectAi.ts'
import { useProjectAiState } from './useProjectAiState.ts'
import { useProjectEditor } from './useProjectEditor.ts'
import { fetchProject, putProject, reasonOf } from './useProjects.ts'
import { settle } from './useProjectSaver.ts'

// 開いている作品の、AIに動画を作ってもらうための台本

export type ScriptWork = 'create' | 'revise' | 'scene'

// 台本を書いてもらっている途中の作品と、その中身。作品を切り替えても、書き終わるのを待つ
const working = ref<ReadonlyMap<string, ScriptWork>>(new Map())
// 開いたときに、台本を作る前の確かめ（料金の目安）をすぐ出す作品。作品の一覧の「AIの台本から動画を作る」から始めたとき
const autoConfirm = ref<string | null>(null)

// 保存した台本から始めたとき、削除されていて参考素材に入れられなかった数
const lostReferences = ref<{ projectId: string; count: number } | null>(null)

const { openId, phase } = useProjectEditor()
const { script: project } = useProjectAiState()
const { orientation } = useMovieEditor()

const busy = computed(() => (openId.value === null ? null : (working.value.get(openId.value) ?? null)))

function setWork(id: string, work: ScriptWork | null) {
  const next = new Map(working.value)
  if (work) next.set(id, work)
  else next.delete(id)
  working.value = next
}

// 台本の欄を始める。もうあれば、そのまま
function startScript() {
  project.value ??= newProjectScript('', orientation.value)
}

// 書けた台本を、頼んだ作品（id）に入れる。待っている間に別の作品を開いていたら、保存してあるものに入れる
async function put(id: string, script: Script, from: ProjectScript): Promise<AiReason | null> {
  const enter = (base: ProjectScript): ProjectScript => ({ ...base, script, orientation: from.orientation, revision: '' })
  if (openId.value === id && phase.value === 'ready') {
    project.value = enter(project.value ?? from)
    return null
  }
  // 開いている途中なら、開き終わってから入れる
  if (openId.value === id && phase.value === 'loading') {
    await new Promise((resolve) => setTimeout(resolve, 200))
    return put(id, script, from)
  }
  try {
    if (!(await settle(id))) return CANNOT_CONNECT
    const saved = await fetchProject(id)
    const ai_script = { ...enter(parseProjectScript(saved.ai_script) ?? from) }
    await putProject(id, { ...projectOfText(projectText(saved)), ai_script }, saved.updated_at)
    return null
  } catch (caught) {
    return reasonOf(caught)
  }
}

// 台本を書いてもらう。work が create なら新しく、revise なら今の台本を直し、scene なら index 番目の場面だけを書き直す
async function write(work: ScriptWork, instructions = '', index: number | null = null): Promise<AiReason | null> {
  const id = openId.value
  const asked = project.value
  if (id === null || !asked || working.value.has(id)) return null
  // 作り直すときは、今の画面の向きに合わせて書いてもらう。直すだけなら、台本の向きのまま
  const from: ProjectScript = { ...asked, orientation: work === 'create' ? orientation.value : asked.orientation }
  setWork(id, work)
  try {
    const res = await fetch('/api/scripts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: from.theme.trim(),
        duration_seconds: from.durationSeconds,
        orientation: from.orientation,
        instructions: from.instructions,
        details: from.details,
        current_script: work === 'create' ? null : from.script,
        revision_instructions: instructions.trim(),
        scene_index: index,
        asset_ids: from.assets.map((asset) => asset.id),
      }),
    })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok || !body) return errorMessage(body, res.status, { en: 'Writing the script', ja: '台本' })
    return await put(id, body as Script, from)
  } catch {
    return CANNOT_CONNECT
  } finally {
    setWork(id, null)
  }
}

// 台本を書いてもらえない理由。書いてもらえるなら null
const themeProblem = computed<Localized | null>(() =>
  project.value?.theme.trim() ? null : { en: 'Write what kind of video you want first.', ja: '先に、どんな動画にするかを書いてください。' },
)
const problem = computed(() => (project.value ? videoProblem(project.value) : null))

// 台本から動画を作ってもらう。字幕は映像に焼き込まず、できたあとに作品の字幕にする
async function makeVideo(): Promise<AiReason | null> {
  const from = project.value
  if (!from?.script || problem.value) return problem.value
  return await askMovie(movieScenes(from.script), {
    script: from.script,
    orientation: orientation.value,
    subtitles: false,
    asset_ids: from.assets.map((asset) => asset.id),
    ...(from.voice === 'none' ? { voice_over: false } : { narrator_voice: from.voice }),
  })
}

export function useProjectScript() {
  return { project, busy, autoConfirm, lostReferences, themeProblem, problem, startScript, write, makeVideo }
}
