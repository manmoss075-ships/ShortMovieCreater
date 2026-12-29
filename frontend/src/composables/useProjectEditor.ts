import { computed, ref, shallowRef, watch } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { type MovieEdit, sameMovieEdit } from '../modules/movieEdit.ts'
import { emptyEdit, projectEditOf, projectInputOf, projectOfText, projectText } from '../modules/project.ts'
import type { Project, ProjectInput } from '../types/api.ts'
import { currentMovieEdit, openMovieEdit } from './useMovieEditor.ts'
import { useNavigation } from './useNavigation.ts'
import { currentProjectAi, openProjectAi } from './useProjectAiState.ts'
import { fetchProject, reasonOf } from './useProjects.ts'
import { change, flush, flushAll, isDirty, type ProjectSaver, retry, saverOf, startSaver, stopSaver } from './useProjectSaver.ts'

// 開いている作品。編集の状態（useMovieEditor）は1つだけなので、開く作品も1つだけにする。
// ほかの画面（素材・Beat Editor など）を見に行っても開いたままにし、別の作品を開いたときに入れ替える
const openId = ref<string | null>(null)
const phase = ref<'closed' | 'loading' | 'ready' | 'failed'>('closed')
// 開けなかった理由
const openError = ref<string | Localized | null>(null)
const saver = shallowRef<ProjectSaver | null>(null)
// 開くのを頼まれた回数。続けて別の作品を開いたとき、前の作品の返事を画面に出さないために使う
let opens = 0
// 開いた直後の編集の状態と、そのもとになった保存してある中身。前の形で保存した作品は、読むときに項目の既定が足される。
// 開いただけで中身が変わったことにして保存しないよう、開いた直後と同じなら、もとの中身のままとみなす
let opened: { edit: MovieEdit; source: ProjectInput } | null = null

const { tab, projectId, go, goProject, replaceWithProject } = useNavigation()

// 今の画面の中身を、保存する文字列にしたもの
function screenText(): string {
  const edit = currentMovieEdit()
  const content = opened && sameMovieEdit(edit, opened.edit) ? opened.source : projectInputOf(edit)
  return projectText({ ...content, ai_script: null, ai_waits: [], ...currentProjectAi(edit) })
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

// 何も開いていない状態にする
function clearScreen() {
  openMovieEdit(emptyEdit())
  openProjectAi({}, currentMovieEdit())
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
  clearScreen()
  try {
    const project = await read(id)
    if (turn !== opens) return false
    const next = startSaver(project)
    const source = projectOfText(next.wanted)
    const edit = projectEditOf(source)
    if (!edit) {
      openError.value = { en: 'The contents of this project could not be read.', ja: 'この作品の中身を読み取れませんでした。' }
      phase.value = 'failed'
      return false
    }
    openMovieEdit(edit)
    opened = { edit: currentMovieEdit(), source }
    openProjectAi(source, currentMovieEdit())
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

// 作品を開いて、編集の画面に移る。開けたら true。
// created は、いま作った作品か。制作の始めの画面で作ったなら、履歴を増やさずに、その画面と置き換える
async function openProject(id: string, created = false): Promise<boolean> {
  if (created && tab.value === 'new') replaceWithProject(id)
  else goProject(id)
  if (openId.value === id && phase.value === 'ready') return true
  leave()
  return await load(id)
}

// 「制作」を開く。編集中の作品があればその続きを、無ければ新しい作品の始まりを出す
function openCreate() {
  if (openId.value !== null && phase.value !== 'failed') goProject(openId.value)
  else go('new')
}

// 編集中の作品を保存して閉じ、新しい作品を始める画面を開く。保存できなければ、閉じずに false
async function startNew(): Promise<boolean> {
  const id = openId.value
  if (id !== null && phase.value === 'ready') {
    const current = saver.value
    if (!(await saveNow()) || !current || isDirty(current)) return false
  }
  // 待っている間に別の作品を開いていたら、そちらは閉じない
  if (openId.value !== id) return true
  if (id !== null) closeProject(id)
  go('new')
  return true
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

function isConflict(target: ProjectSaver): boolean {
  return target.state === 'conflict'
}

// AIが作ったものを、開いている作品に入れる。apply で、画面の状態をその場で変える。
// ほかのタブが先に受け取っていることがあるので、保存を終え、最新の作品にしてから入れる。
// 入れられたら true。false なら、入れていないか、ほかのタブが受け取ったあとの作品を読み込み直した
async function receive(apply: () => void): Promise<boolean> {
  const current = saver.value
  if (phase.value !== 'ready' || !current || !(await saveNow())) return false
  await refresh()
  // 待っている間に、読み込み直した（クリップの key が変わる）・別の作品を開いた・続きを編集したなら、次に聞いたときにやり直す
  if (saver.value !== current || isDirty(current) || current.state !== 'saved') return false
  apply()
  sync()
  const applied = current.wanted
  // 保存できなくても、つながったときに送られるので、入れたことにする
  if ((await flush(current)) || !isConflict(current)) return true
  // 同時にほかのタブが受け取った。入れたもののほかに変えていなければ、そのまま読み込み直してよい
  if (saver.value === current && current.wanted === applied) await discardAndReload()
  return false
}

// 作品を閉じる（消したとき・新しく作るとき）。保存できていない分の控えは残す（元に戻したときのため）
export function closeProject(id: string) {
  stopSaver(id, false)
  if (openId.value !== id) return
  opens++
  openId.value = null
  phase.value = 'closed'
  saver.value = null
  clearScreen()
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
  return { openId, phase, openError, saveState, saveError, openProject, openCreate, startNew, reopen, saveNow, receive, retrySave, discardAndReload }
}
