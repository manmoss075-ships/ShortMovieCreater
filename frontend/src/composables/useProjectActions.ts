import { ref } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { projectOfText, projectText, UNTITLED_PROJECT } from '../modules/project.ts'
import { deletedMessage } from '../modules/undo.ts'
import type { ProjectSummary } from '../types/api.ts'
import { useMovieEditor } from './useMovieEditor.ts'
import { closeProject, useProjectEditor } from './useProjectEditor.ts'
import { copyProject, deleteProject, fetchProject, put, putProject, reasonOf } from './useProjects.ts'
import { settle } from './useProjectSaver.ts'
import { useUndoNotice } from './useUndoNotice.ts'

// 作品の一覧での操作（名前を変える・複製・消す）ができなかった理由
const error = ref<string | Localized | null>(null)

export const NOT_SAVED: Localized = {
  en: 'The latest changes to this project are not saved yet. Open it to check.',
  ja: 'この作品には、まだ保存できていない変更があります。開いて確かめてください。',
}

const { openId, phase, saveNow } = useProjectEditor()
const { title: openTitle } = useMovieEditor()
const { show, restoreItem, oneByOne } = useUndoNotice()

function isOpen(id: string): boolean {
  return openId.value === id && phase.value === 'ready'
}

// 直したばかりの分が抜けないよう、保存を終えてから次に進む。終えられなければ false
function finishSaving(id: string): Promise<boolean> {
  return isOpen(id) ? saveNow() : settle(id)
}

async function attempt(task: () => Promise<boolean>): Promise<boolean> {
  error.value = null
  try {
    return await task()
  } catch (caught) {
    error.value = reasonOf(caught)
    return false
  }
}

// 名前を変える。変えられなければ、理由を出して false
function rename(id: string, title: string): Promise<boolean> {
  return attempt(async () => {
    if (isOpen(id)) {
      // 開いている作品は、編集の状態と食い違わないよう、編集の画面で変えたのと同じにする
      openTitle.value = title
      if (await saveNow()) return true
    } else if (await settle(id)) {
      const project = await fetchProject(id)
      await putProject(id, { ...projectOfText(projectText(project)), title }, project.updated_at)
      return true
    }
    error.value = NOT_SAVED
    return false
  })
}

// 複製して、一覧の先頭に足す
function copy(id: string): Promise<boolean> {
  return attempt(async () => {
    if (!(await finishSaving(id))) {
      error.value = NOT_SAVED
      return false
    }
    await copyProject(id)
    return true
  })
}

// 消す。すぐなら知らせから元に戻せる。書き出した動画と素材は残る
function remove(project: ProjectSummary): Promise<boolean> {
  return attempt(async () => {
    // 元に戻したときに最後の変更まで戻るよう、先に保存する。保存できなくても、控えは残るので消してよい
    await finishSaving(project.id)
    await deleteProject(project.id)
    closeProject(project.id)
    show(deletedMessage({ en: 'Project', ja: '作品' }, project.title || UNTITLED_PROJECT), {
      undo: () => restoreItem<ProjectSummary>(`/api/projects/${project.id}`, put),
    })
    return true
  })
}

export function useProjectActions() {
  return { error, rename, copy, remove: (project: ProjectSummary) => oneByOne(() => remove(project)) }
}
