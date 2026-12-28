import { ref } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { parseLayoutDraft } from '../modules/layoutDraft.ts'
import { type Measured, type Moved, movedLayout, movedNarration, type MovedNotice, movedScript, parseNotices } from '../modules/movedDraft.ts'
import { hasClips, parseMovieEdit } from '../modules/movieEdit.ts'
import { parseNarrationDraft } from '../modules/narrationDraft.ts'
import { projectInputOf, projectText } from '../modules/project.ts'
import { parseScriptDraft } from '../modules/scriptDraft.ts'
import type { Asset, LayoutStylesInfo, ProjectInput } from '../types/api.ts'
import { dropDraft } from './useDraft.ts'
import { useLocale } from './useLocale.ts'
import { measure, measureImage } from './useMovieEditor.ts'
import { createProject, fetchProject, fetchProjects, reasonOf } from './useProjects.ts'

// 前の画面がブラウザーに残していた書きかけを、最初に1回だけ作品にして移す。AIは呼ばない。
// 作品ができたのを確かめてから書きかけを消すので、途中で失敗しても、次に作品の一覧を開いたときにもう一度試せる

const NOTICES_KEY = 'moved-drafts'

// 移せなかった理由。書きかけは残っている
const moveError = ref<string | Localized | null>(null)
// 移したことの知らせ。閉じるまで残す
const notices = ref<MovedNotice[]>(parseNotices(read(NOTICES_KEY)))
let moving: Promise<void> | null = null

const { t } = useLocale()

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

// ほかのタブが足した・閉じたものも合わせる
window.addEventListener('storage', ({ key, newValue }) => {
  if (key === NOTICES_KEY) notices.value = parseNotices(newValue)
})

function saveNotices(next: MovedNotice[]) {
  localStorage.setItem(NOTICES_KEY, JSON.stringify(next))
  notices.value = next
}

// 知らせには、作品に入れられなかった中身もある。残せなければ例外にして、書きかけを消さない
function addNotice({ kind, notes, leftovers }: Moved, project: MovedNotice['project']) {
  const id = `${kind}-${project?.id ?? ''}`
  saveNotices([...parseNotices(read(NOTICES_KEY)).filter((notice) => notice.id !== id), { id, kind, project, notes, leftovers }])
}

function closeNotice(id: string) {
  const rest = parseNotices(read(NOTICES_KEY)).filter((notice) => notice.id !== id)
  try {
    saveNotices(rest)
  } catch {
    notices.value = rest
  }
}

// ---- 書きかけごとの、作品の中身の作り方。読めない書きかけなら null

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

// もう無い・読めない素材は null
async function measured(asset: Asset | undefined | null, library: Asset[]): Promise<Measured | null> {
  const found = library.find((item) => item.id === asset?.id)
  if (!found) return null
  if (found.kind === 'image') return { asset: found, seconds: null, orientation: await measureImage(found.url) }
  const file = await measure(found.url, found.kind)
  return file && { asset: found, seconds: file.seconds, orientation: file.media }
}

async function moveLayout(text: string): Promise<Moved | null> {
  const draft = parseLayoutDraft(text)
  if (!draft) return null
  const library = (await getJson('/api/assets')) as Asset[]
  const info = (await getJson('/api/videos/layouts/styles')) as LayoutStylesInfo
  return movedLayout(draft, await measured(draft.asset, library), await measured(draft.form?.audio?.asset, library), info, t)
}

// 作品ができる前の編集画面の書きかけは、作品と同じ形なので、そのまま移す。知らせは出さない
function movieContent(text: string): ProjectInput | null {
  const edit = parseMovieEdit(text)
  return edit && hasClips(edit) ? projectInputOf(edit) : null
}

const MOVES: { key: string; convert: (text: string) => Promise<Moved | null> | Moved | null }[] = [
  { key: 'shorts-draft', convert: moveLayout },
  {
    key: 'scenario-draft',
    convert: (text) => {
      const draft = parseScriptDraft(text)
      return draft && movedScript(draft, t)
    },
  },
  {
    key: 'narration-draft',
    convert: (text) => {
      const draft = parseNarrationDraft(text)
      return draft && movedNarration(draft, t)
    },
  },
]
const MOVIE_KEY = 'movie-editor-draft'

// ---- 移す

// 同じ中身の作品が、もうあれば、そのID。前に移したとき、返事を受け取る前にページを閉じていると、作品だけができていることがある
async function alreadyMoved(content: ProjectInput): Promise<string | null> {
  const text = projectText(content)
  const similar = (await fetchProjects()).filter((project) => project.title === content.title && project.seconds === content.seconds)
  for (const { id } of similar) if (projectText(await fetchProject(id)) === text) return id
  return null
}

// 作品を作り、保存できたのを確かめて、IDを返す
async function toProject(content: ProjectInput): Promise<string> {
  const moved = await alreadyMoved(content)
  if (moved !== null) return moved
  const { id } = await createProject(content)
  if (projectText(await fetchProject(id)) !== projectText(content)) throw new Error('移した作品の中身が違います')
  return id
}

async function moveMovie() {
  const text = read(MOVIE_KEY)
  const content = text === null ? null : movieContent(text)
  if (text === null || !content) return
  await toProject(content)
  dropDraft(MOVIE_KEY, text)
}

async function moveDraft({ key, convert }: (typeof MOVES)[number]) {
  // ほかのタブが移し終えたあとかもしれないので、順番が来てから読む
  const text = read(key)
  const moved = text === null ? null : await convert(text)
  if (text === null || !moved) return
  const { content, leftovers } = moved
  if (content) addNotice(moved, { id: await toProject(content), title: content.title })
  else if (leftovers.length > 0) addNotice(moved, null)
  dropDraft(key, text)
}

async function moveAll() {
  let failed: unknown = null
  for (const move of [moveMovie, ...MOVES.map((item) => () => moveDraft(item))]) {
    try {
      await move()
    } catch (caught) {
      failed ??= caught
    }
  }
  if (failed) throw failed
}

// 残っている書きかけを、作品にして移す。無ければ何もしない。2つのタブで同時に移さないよう、ブラウザーの鍵で順番にする
function moveDrafts(): Promise<void> {
  if ([MOVIE_KEY, ...MOVES.map(({ key }) => key)].every((key) => read(key) === null)) return Promise.resolve()
  moving ??= (async () => {
    try {
      // localhost 以外の http で開いていると、鍵は使えない
      if ('locks' in navigator) await navigator.locks.request(MOVIE_KEY, moveAll)
      else await moveAll()
      moveError.value = null
    } catch (caught) {
      moveError.value = reasonOf(caught)
    } finally {
      moving = null
    }
  })()
  return moving
}

export function useDraftMoves() {
  return { moveError, moveDrafts, notices, closeNotice }
}
