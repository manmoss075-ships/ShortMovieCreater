import { ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import { putByDate } from '../modules/undo.ts'
import type { Project, ProjectInput, ProjectSummary } from '../types/api.ts'
import { useLocale } from './useLocale.ts'

// 返事をこれより長く待たない（ミリ秒）。待ったままになると、後ろの変更も保存できなくなるため
const TIMEOUT_MS = 20_000
// ページを閉じても送り終えられる依頼の大きさ（バイト）。ブラウザーの上限は 64KB で、超えると送れない
const MAX_KEEPALIVE_BYTES = 60_000

// ---- 作品の API

// 作品の API の失敗。status は HTTP の状態で、返事を受け取れなかったなら null
export class ProjectRequestError extends Error {
  readonly reason: string | Localized
  readonly status: number | null

  constructor(reason: string | Localized, status: number | null) {
    super(typeof reason === 'string' ? reason : reason.en)
    this.reason = reason
    this.status = status
  }
}

// 失敗した理由。画面に出すときは t() で今の言語にする
export function reasonOf(caught: unknown): string | Localized {
  return caught instanceof ProjectRequestError ? caught.reason : CANNOT_CONNECT
}

async function request(path: string, what: Localized, init: RequestInit = {}): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(`/api/projects${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new ProjectRequestError(CANNOT_CONNECT, null)
  }
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) throw new ProjectRequestError(errorMessage(body, res.status, what), res.status)
  // 204 のほかで中身を読めなければ、途中で切れている
  if (body === null && res.status !== 204) throw new ProjectRequestError(CANNOT_CONNECT, null)
  return body
}

function withBody(method: 'POST' | 'PUT', content: unknown): RequestInit {
  const body = JSON.stringify(content)
  const keepalive = new Blob([body]).size <= MAX_KEEPALIVE_BYTES
  return { method, headers: { 'Content-Type': 'application/json' }, body, keepalive }
}

export async function fetchProjects(): Promise<ProjectSummary[]> {
  return (await request('', { en: 'Loading the project list', ja: '作品の一覧' })) as ProjectSummary[]
}

export async function fetchProject(id: string): Promise<Project> {
  return (await request(`/${id}`, { en: 'Opening the project', ja: '作品の画面' })) as Project
}

// 作品を上書きする。base は、直す前に読んだ updated_at
export async function putProject(id: string, content: ProjectInput, base: string): Promise<Project> {
  // AIの台本と待っているものは、省くと「今のまま」になるので、無いことも送る
  const init = withBody('PUT', { ai_script: null, ai_waits: [], ...content, base_updated_at: base })
  const project = (await request(`/${id}`, { en: 'Saving the project', ja: '作品の保存' }, init)) as Project
  put(project)
  return project
}

export async function createProject(content: ProjectInput): Promise<Project> {
  const project = (await request('', { en: 'Creating the project', ja: '作品' }, withBody('POST', content))) as Project
  put(project)
  return project
}

export async function copyProject(id: string): Promise<Project> {
  const project = (await request(`/${id}/copy`, { en: 'Duplicating the project', ja: '作品の複製' }, { method: 'POST' })) as Project
  put(project)
  return project
}

// 作品を消す。もう無ければ（ほかの画面で消した）、消せたものとして扱う
export async function deleteProject(id: string): Promise<void> {
  try {
    await request(`/${id}`, { en: 'Deleting the project', ja: '作品の削除' }, { method: 'DELETE' })
  } catch (caught) {
    if (!(caught instanceof ProjectRequestError) || caught.status !== 404) throw caught
  }
  edits++
  projects.value = projects.value.filter((project) => project.id !== id)
}

// ---- 作品の一覧。最後に保存した日時の新しい順。どの画面も同じものを見るので、関数の外に1つだけ持つ

const projects = ref<ProjectSummary[]>([])
// 一覧を一度でも読めたか
const loaded = ref(false)
const loading = ref(false)
const loadError = ref('')
// 読み込みの回数と、保存・削除などで一覧を直した回数。古い応答で新しい一覧を上書きしないために使う
let loads = 0
let edits = 0
const { t } = useLocale()

async function reload() {
  const load = ++loads
  const editsBefore = edits
  loading.value = true
  try {
    const list = await fetchProjects()
    // 待っている間に、もう一度読み始めていたら、そちらに任せる
    if (load !== loads) return
    // 待っている間に一覧を直していたら、この応答には入っていないかもしれないので読み直す
    if (editsBefore !== edits) {
      void reload()
      return
    }
    projects.value = list
    loaded.value = true
    loadError.value = ''
  } catch (caught) {
    if (load === loads) loadError.value = t(reasonOf(caught))
  } finally {
    if (load === loads) loading.value = false
  }
}

// 作った・保存した・元に戻した作品を、一覧に入れる
export function put(project: ProjectSummary) {
  edits++
  projects.value = putByDate(projects.value, project, (item) => item.updated_at)
}

export function useProjects() {
  return { projects, loaded, loading, loadError, reload }
}
