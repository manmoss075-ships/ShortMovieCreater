import { ref } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { hasClips, parseMovieEdit } from '../modules/movieEdit.ts'
import { projectInputOf, projectText } from '../modules/project.ts'
import type { ProjectInput } from '../types/api.ts'
import { dropDraft } from './useDraft.ts'
import { createProject, fetchProject, fetchProjects, reasonOf } from './useProjects.ts'

// 作品ができる前の Movie Editor が、ブラウザーに1つだけ残していた編集。最初に1回だけ作品にして移す
const DRAFT_KEY = 'movie-editor-draft'

// 移せなかった理由。編集は残っていて、次に作品の一覧を開いたときにもう一度試す
const moveError = ref<string | Localized | null>(null)
let moving: Promise<void> | null = null

function readDraft(): string | null {
  try {
    return localStorage.getItem(DRAFT_KEY)
  } catch {
    return null
  }
}

// 同じ中身の作品が、もうあるか。前に移したとき、返事を受け取る前にページを閉じていると、作品だけができていることがある
async function alreadyMoved(content: ProjectInput): Promise<boolean> {
  const text = projectText(content)
  const similar = (await fetchProjects()).filter((project) => project.title === content.title && project.seconds === content.seconds)
  for (const { id } of similar) if (projectText(await fetchProject(id)) === text) return true
  return false
}

async function move() {
  // ほかのタブが移し終えたあとかもしれないので、順番が来てから読む
  const text = readDraft()
  const edit = text === null ? null : parseMovieEdit(text)
  if (text === null || !edit || !hasClips(edit)) return
  const content = projectInputOf(edit)
  if (!(await alreadyMoved(content))) {
    const project = await createProject(content)
    // 保存できたのを確かめてから消す
    if (projectText(await fetchProject(project.id)) !== projectText(content)) throw new Error('移した作品の中身が違います')
  }
  dropDraft(DRAFT_KEY, text)
}

// 残っている編集を、作品にして移す。無ければ何もしない。2つのタブで同時に移さないよう、ブラウザーの鍵で順番にする
function moveMovieDraft(): Promise<void> {
  if (readDraft() === null) return Promise.resolve()
  moving ??= (async () => {
    try {
      // localhost 以外の http で開いていると、鍵は使えない
      if ('locks' in navigator) await navigator.locks.request(DRAFT_KEY, move)
      else await move()
      moveError.value = null
    } catch (caught) {
      moveError.value = reasonOf(caught)
    } finally {
      moving = null
    }
  })()
  return moving
}

export function useMovieDraft() {
  return { moveError, moveMovieDraft }
}
