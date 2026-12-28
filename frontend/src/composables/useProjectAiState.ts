import { computed, ref } from 'vue'
import type { MovieEdit } from '../modules/movieEdit.ts'
import { type AiWait, parseAi, type ProjectAi, type ProjectScript, savedAi } from '../modules/projectAi.ts'
import type { ProjectInput } from '../types/api.ts'

// 開いている作品の、AIの台本と、AIに頼んで待っているもの。作品と一緒に保存する（useProjectEditor）。
// 編集の状態（MovieEdit）には入れない。元に戻す（⌘Z）で待っているものを忘れたり、
// 頼んだだけで「書き出し後に変更あり」になったりしないようにするため
const script = ref<ProjectScript | null>(null)
const waits = ref<AiWait[]>([])
// まだ頼んでいる途中の番号。断られることがあるので、頼み終わるまでは「作っています」と出さない
const asking = ref<ReadonlySet<string>>(new Set())

type Saved = Pick<ProjectInput, 'ai_script' | 'ai_waits'>

// 開いた直後の、保存する形にしたものと、もとの中身。読み取れなかった項目があっても、開いただけでは保存しないため
let opened: { text: string; source: Saved } | null = null

function saved(edit: MovieEdit): Saved {
  const ai: ProjectAi = { script: script.value, waits: waits.value }
  return savedAi(ai, edit)
}

// 保存する中身。開いてから変えていなければ、もとの中身のまま
export function currentProjectAi(edit: MovieEdit): Saved {
  const now = saved(edit)
  return opened && JSON.stringify(now) === opened.text ? opened.source : now
}

// 開いた作品のものに入れ替える。edit は、開いたあとの編集の状態。作品を閉じるときは、空の content を渡す
export function openProjectAi(content: Saved, edit: MovieEdit) {
  const next = parseAi(content, edit)
  script.value = next.script
  waits.value = next.waits
  opened = { text: JSON.stringify(saved(edit)), source: { ai_script: content.ai_script, ai_waits: content.ai_waits } }
}

function addWait(wait: AiWait) {
  waits.value = [...waits.value, wait]
}

function removeWait(ticket: string) {
  waits.value = waits.value.filter((wait) => wait.ticket !== ticket)
}

function setAsking(ticket: string, on: boolean) {
  const next = new Set(asking.value)
  if (on) next.add(ticket)
  else next.delete(ticket)
  asking.value = next
}

// 頼み終えて、待っているもの
const asked = computed(() => waits.value.filter((wait) => !asking.value.has(wait.ticket)))

// 台本から動画を作ってもらっている途中のもの
const movieWait = computed(() => asked.value.find((wait) => wait.kind === 'movie') ?? null)

// key の場面を作ってもらっている途中のもの
function sceneWait(key: string): AiWait | null {
  return asked.value.find((wait) => wait.kind === 'scene' && wait.key === key) ?? null
}

// keys のどれかの字幕を読み上げてもらっている途中のもの
function voiceWait(keys: string[]): AiWait | null {
  return asked.value.find((wait) => wait.kind === 'voice' && wait.targets.some((target) => keys.includes(target.key))) ?? null
}

export function useProjectAiState() {
  return { script, waits, asking, setAsking, addWait, removeWait, movieWait, sceneWait, voiceWait }
}
