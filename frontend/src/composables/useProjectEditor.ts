import { computed, ref, shallowRef, watch } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { type MovieEdit, sameMovieEdit } from '../modules/movieEdit.ts'
import { emptyEdit, projectEditOf, projectInputOf, projectOfText, projectText } from '../modules/project.ts'
import type { Project } from '../types/api.ts'
import { currentMovieEdit, openMovieEdit } from './useMovieEditor.ts'
import { useNavigation } from './useNavigation.ts'
import { fetchProject, reasonOf } from './useProjects.ts'
import { change, flush, flushAll, isDirty, type ProjectSaver, retry, saverOf, startSaver, stopSaver } from './useProjectSaver.ts'

// 開いている作品。編集の状態（useMovieEditor）は1つだけなので、開く作品も1つだけにする。
// ほかの画面（素材・Jobs など）を見に行っても開いたままにし、別の作品を開いたときに入れ替える
const openId = ref<string | null>(null)
const phase = ref<'closed' | 'loading' | 'ready' | 'failed'>('closed')
// 開けなかった理由
const openError = ref<string | Localized | null>(null)
const saver = shallowRef<ProjectSaver | null>(null)
// 開くのを頼まれた回数。続けて別の作品を開いたとき、前の作品の返事を画面に出さないために使う
let opens = 0
// 開いた直後の編集の状態と、そのもとになった保存してある中身。前の形で保存した作品は、読むときに項目の既定が足される。
// 開いただけで中身が変わったことにして保存しないよう、開いた直後と同じなら、もとの中身のままとみなす
let opened: { edit: MovieEdit; source: string } | null = null

const { tab, projectId, goProject } = useNavigation()

// 今の画面の中身を、保存する文字列にしたもの
function screenText(): string {
  const edit = currentMovieEdit()
  return opened && sameMovieEdit(edit, opened.edit) ? opened.source : projectText(projectInputOf(edit))
}

// 画面の今の中身を、保存する中身にする。待たずに確かめたいとき（作品を離れる・書き出すなど）に呼ぶ
function sync() {
  if (phase.value === 'ready' && saver.value) change(saver.value, screenText())
}

watch(() => (phase.value === 'ready' ? screenText() : null), sync)

// 今の中身を、待たずに保存する。保存できたら true
async function saveNow(): Promise<boolean> {
  sync()
  return saver.value !== null && (await flush(saver.value))
}

// 作品を読む。後ろで保存が続いていれば、終わってから読む
async function read(id: string): Promise<Project> {
  for (;;) {
    const before = saverOf(id)
    if (before) await flush(before)
    const base = before?.base
    const project = await fetchProject(id)
    // 読んでいる間に、後ろの保存が進んでいたら、読んだものは古い
    if (saverOf(id) === before && !before?.running && before?.base === base) return project
  }
}

// 作品を読んで、編集の状態を入れ替える。開けたら true
async function load(id: string): Promise<boolean> {
  const turn = ++opens
  openId.value = id
  phase.value = 'loading'
  openError.value = null
  saver.value = null
  // 読んでいる間に、前の作品の内容が見えたり、変えられたりしないようにする
  openMovieEdit(emptyEdit())
  try {
    const project = await read(id)
    if (turn !== opens) return false
    const next = startSaver(project)
    const edit = projectEditOf(projectOfText(next.wanted))
    if (!edit) {
      openError.value = { en: 'The contents of this project could not be read.', ja: 'この作品の中身を読み取れませんでした。' }
      phase.value = 'failed'
      return false
    }
    openMovieEdit(edit)
    opened = { edit: currentMovieEdit(), source: next.wanted }
    saver.value = next
    phase.value = 'ready'
    // 前に開いたときに間に合わなかった分を送る
    if (isDirty(next)) void flush(next)
    return true
  } catch (caught) {
    if (turn === opens) {
      openError.value = reasonOf(caught)
      phase.value = 'failed'
    }
    return false
  }
}

// 開いたままの作品に戻ってきた。変えたものが無く、別の画面で変更されていれば、読み込み直す
async function refresh() {
  const current = saver.value
  if (phase.value !== 'ready' || !current || isDirty(current)) return
  const { base } = current
  const project = await fetchProject(current.id).catch(() => null)
  sync()
  if (!project || saver.value !== current || isDirty(current) || current.base !== base || project.updated_at === base) return
  if (projectText(project) === current.saved) current.base = project.updated_at
  else await load(current.id)
}

// 作品を離れるとき、最後の変更を保存する。待たずに次へ進んでよい（後ろで送り終え、控えも残る）
function leave() {
  sync()
  if (saver.value && isDirty(saver.value)) void flush(saver.value)
}

// 作品を開いて、編集の画面に移る。開けたら true
async function openProject(id: string): Promise<boolean> {
  goProject(id)
  if (openId.value === id && phase.value === 'ready') return true
  leave()
  return await load(id)
}

// 開けなかった作品を、もう一度開く
function reopen() {
  if (openId.value) void load(openId.value)
}

// 別の画面で変更されていたとき、ここでの変更を捨てて、保存してあるものを読み込み直す。
// 先に読めることを確かめ、つながらなければ何も捨てない
async function discardAndReload() {
  const current = saver.value
  if (!current) return
  try {
    await fetchProject(current.id)
  } catch (caught) {
    current.reason = reasonOf(caught)
    return
  }
  if (saver.value !== current) return
  stopSaver(current.id, true)
  await load(current.id)
}

// 消した作品を閉じる。保存できていない分の控えは残す（元に戻したときのため）
export function closeProject(id: string) {
  stopSaver(id, false)
  if (openId.value !== id) return
  opens++
  openId.value = null
  phase.value = 'closed'
  saver.value = null
  openMovieEdit(emptyEdit())
}

// URL（「#/projects/<ID>」）に合わせて作品を開く。再読み込みや「戻る」でも、同じ作品が開く
watch(
  [tab, projectId],
  ([nextTab, id]) => {
    if (nextTab !== 'project' || id === null) leave()
    else if (openId.value === id && phase.value !== 'failed') void refresh()
    else {
      leave()
      void load(id)
    }
  },
  { immediate: true },
)

// 画面を閉じる・隠すときに、最後の変更を送る。間に合わない分は控えに残り、次に開いたときに送る
function onHide() {
  sync()
  flushAll()
}
window.addEventListener('pagehide', onHide)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') onHide()
})

// 保存の状態と、保存できていない理由。作品を開いていなければ null
const saveState = computed(() => saver.value?.state ?? null)
const saveError = computed(() => saver.value?.reason ?? null)

function retrySave() {
  sync()
  if (saver.value) retry(saver.value)
}

export function useProjectEditor() {
  return { openId, phase, openError, saveState, saveError, openProject, reopen, saveNow, retrySave, discardAndReload }
}
