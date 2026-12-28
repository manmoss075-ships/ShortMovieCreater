import { shallowReactive } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { projectOfText, projectText } from '../modules/project.ts'
import { openDraft, serializeDraft } from '../modules/savedDraft.ts'
import type { Project } from '../types/api.ts'
import { type DraftFormat, dropDraft, loadDraft, storeDraft } from './useDraft.ts'
import { fetchProject, ProjectRequestError, putProject, reasonOf } from './useProjects.ts'

// 作品の自動保存。1つの作品につき順番に1つずつ送り、返ってきた updated_at を次の base_updated_at に使う。
// 作品を切り替えても、前の作品の分は後ろで送り終える。送り終えていない分はブラウザーに控え、次に開いたときに送る

// 変わってから保存するまで待つ時間（ミリ秒）。ドラッグや文字の入力の途中で、何度も送らないように
const SAVE_DELAY_MS = 800
// つながらなかったあと、もう一度送ってみるまでの時間（ミリ秒）
const RETRY_MS = 5000

// saved は保存した、saving はこれから保存する・保存している、failed は保存できていない、
// conflict は別の画面で変更されていて、上書きしないよう保存を止めている
export type SaveState = 'saved' | 'saving' | 'failed' | 'conflict'

// 1つの作品の保存。中身はどれも projectText() の文字列で持つ
export type ProjectSaver = {
  readonly id: string
  // 保存してあるものの updated_at と中身。ブラウザーの控えから始めたときは、確かめるまで中身が分からないので null
  base: string
  saved: string | null
  // 保存したい中身（画面の今の中身）
  wanted: string
  // 送ったが、届いたか分からない中身（返事を受け取る前に、ページを閉じた・つながらなくなった）。無ければ null
  sent: string | null
  state: SaveState
  // 保存できていない理由
  reason: string | Localized | null
  timer: ReturnType<typeof setTimeout> | undefined
  // 送っている途中なら、その終わり
  running: Promise<void> | null
  // ブラウザーに控えた文字列。控えていなければ null
  kept: string | null
}

// 作品のIDごとに1つ。同じ作品を2つの流れで送らないよう、関数の外で持つ
const savers = new Map<string, ProjectSaver>()

// まだ保存できていない（届いたか分からない）中身があるか
export function isDirty(saver: ProjectSaver): boolean {
  return saver.wanted !== saver.saved || saver.sent !== null
}

export function saverOf(id: string): ProjectSaver | undefined {
  return savers.get(id)
}

// ---- ブラウザーの控え

type Kept = Pick<ProjectSaver, 'base' | 'sent' | 'wanted'>

function isContent(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    return typeof projectOfText(value).edit === 'object'
  } catch {
    return false
  }
}

function keptFormat(id: string): DraftFormat<Kept> {
  return {
    key: `project-draft-${id}`,
    parse(text) {
      const draft = openDraft(text)
      if (!draft || typeof draft.base !== 'string' || !isContent(draft.wanted)) return null
      return { base: draft.base, sent: isContent(draft.sent) ? draft.sent : null, wanted: draft.wanted }
    },
    // 控えを消すときに文字列で見比べるので、項目の順をそろえる
    serialize: ({ base, sent, wanted }) => serializeDraft({ base, sent, wanted }),
  }
}

// 保存できていない中身を控える。もう保存できていれば、控えを消す
function keep(saver: ProjectSaver) {
  const format = keptFormat(saver.id)
  if (isDirty(saver)) saver.kept = storeDraft(format, saver) ?? saver.kept
  else if (saver.kept !== null) {
    dropDraft(format.key, saver.kept)
    saver.kept = null
  }
}

// 前に開いたときの控えから始める。無ければ undefined
function fromKept(id: string): ProjectSaver | undefined {
  const format = keptFormat(id)
  const kept = loadDraft(format)
  if (!kept) return undefined
  return shallowReactive<ProjectSaver>({
    id,
    ...kept,
    saved: null,
    state: 'saving',
    reason: null,
    timer: undefined,
    running: null,
    kept: format.serialize(kept),
  })
}

// この作品の、保存を終えていないもの。この画面で終わっていても、閉じたほかのタブの控えが残っていることがある
function unfinished(id: string): ProjectSaver | undefined {
  const saver = savers.get(id)
  return saver && isDirty(saver) ? saver : fromKept(id)
}

// ---- 送る

// バックエンドの今の作品と、送るつもりのものを突き合わせる。
// 読んだときから変わっていないか、変えたのが自分（返事を受け取れなかった保存）なら、続きを送れるようにする。
// 別の画面で変わっていたら、上書きしないよう止める
function reconcile(saver: ProjectSaver, project: Project) {
  const current = projectText(project)
  if (project.updated_at !== saver.base && ![saver.sent, saver.wanted, saver.saved].includes(current)) {
    saver.state = 'conflict'
    return
  }
  saver.base = project.updated_at
  saver.saved = current
  saver.sent = null
}

// 1回送る。送れたか、送るものが無ければ true
async function attempt(saver: ProjectSaver): Promise<boolean> {
  try {
    if (saver.sent !== null || saver.saved === null) {
      reconcile(saver, await fetchProject(saver.id))
      if (saver.state === 'conflict') return false
    }
    const text = saver.wanted
    if (text === saver.saved) return true
    // 返事を受け取る前にページを閉じても、届いていたかを次に確かめられるよう、送る前に控える
    saver.sent = text
    keep(saver)
    const project = await putProject(saver.id, projectOfText(text), saver.base)
    saver.base = project.updated_at
    saver.saved = text
    saver.sent = null
    return true
  } catch (caught) {
    const status = caught instanceof ProjectRequestError ? caught.status : null
    if (status === 409) return await checkConflict(saver)
    saver.state = 'failed'
    saver.reason = reasonOf(caught)
    if (status === null || status >= 500) schedule(saver, RETRY_MS)
    // 断られたもの（大きすぎるなど）は、同じものを送っても通らないので、直すか「もう一度試す」まで待つ
    else saver.sent = null
    return false
  }
}

// 409 が返ったとき。別の画面が保存したのが同じ中身なら、保存できたものとして続ける
async function checkConflict(saver: ProjectSaver): Promise<boolean> {
  saver.sent = null
  try {
    reconcile(saver, await fetchProject(saver.id))
  } catch {
    saver.state = 'conflict'
  }
  return saver.state !== 'conflict'
}

// 送る。送っている途中なら、その終わりを返す（同じ作品を並べて送らない）
function run(saver: ProjectSaver): Promise<void> {
  saver.running ??= send(saver).finally(() => {
    saver.running = null
  })
  return saver.running
}

async function send(saver: ProjectSaver) {
  clearTimeout(saver.timer)
  saver.timer = undefined
  keep(saver)
  if (saver.state === 'conflict' || !isDirty(saver)) return
  const tried = saver.wanted
  if (await attempt(saver)) {
    saver.reason = null
    saver.state = isDirty(saver) ? 'saving' : 'saved'
  }
  keep(saver)
  // 送っている間に変わった分は、少し待って続けて送る
  if (isDirty(saver) && saver.timer === undefined && (saver.state === 'saving' || saver.wanted !== tried)) schedule(saver, SAVE_DELAY_MS)
}

function schedule(saver: ProjectSaver, delay: number) {
  // 消した作品・読み込み直した作品の、前の保存は続けない
  if (savers.get(saver.id) !== saver) return
  clearTimeout(saver.timer)
  saver.timer = setTimeout(() => {
    saver.timer = undefined
    void run(saver)
  }, delay)
}

// 保存したい中身が変わった
export function change(saver: ProjectSaver, text: string) {
  if (text === saver.wanted) return
  saver.wanted = text
  if (!isDirty(saver) && saver.state !== 'conflict') {
    // 保存してあるものに戻った
    clearTimeout(saver.timer)
    saver.timer = undefined
    saver.reason = null
    saver.state = 'saved'
    keep(saver)
    return
  }
  // 失敗しているあいだは、打つたびに表示が切り替わらないよう、保存できるまで失敗のままにする
  if (saver.state === 'saved') saver.state = 'saving'
  // 送っている途中なら、終わったあとに続きを送る（send）
  if (saver.running === null) schedule(saver, SAVE_DELAY_MS)
}

// 今の中身を、待たずに送る。保存できたら（送ったあとに変えた分は除く）true
export async function flush(saver: ProjectSaver): Promise<boolean> {
  // 送っている途中でページを閉じても残るよう、先に控える
  keep(saver)
  if (saver.running) await saver.running
  if (isDirty(saver)) await run(saver)
  return saver.state === 'saved' || saver.state === 'saving'
}

// 「もう一度試す」
export function retry(saver: ProjectSaver) {
  if (saver.state === 'failed') saver.state = 'saving'
  void run(saver)
}

// この作品の、保存できていない分（前に開いたときの控えも）を送り終える。無ければすぐ true
export async function settle(id: string): Promise<boolean> {
  const saver = unfinished(id)
  if (!saver) return true
  savers.set(id, saver)
  return await flush(saver)
}

// 開くために読んだ作品の保存を始める。送り終えていない分があれば、それを wanted に持って始まる
// （その間に別の画面で変更されていれば conflict になる）
export function startSaver(project: Project): ProjectSaver {
  const left = unfinished(project.id)
  if (left) {
    savers.set(project.id, left)
    left.state = 'saving'
    reconcile(left, project)
    if (left.state === 'saving' && !isDirty(left)) left.state = 'saved'
    keep(left)
    return left
  }
  const text = projectText(project)
  const saver = shallowReactive<ProjectSaver>({
    id: project.id,
    base: project.updated_at,
    saved: text,
    wanted: text,
    sent: null,
    state: 'saved',
    reason: null,
    timer: undefined,
    running: null,
    kept: null,
  })
  savers.set(project.id, saver)
  return saver
}

// この作品の保存をやめる。discard なら、保存できていない分の控えも捨てる
export function stopSaver(id: string, discard: boolean) {
  const saver = savers.get(id)
  if (!saver) return
  clearTimeout(saver.timer)
  keep(saver)
  savers.delete(id)
  if (discard && saver.kept !== null) dropDraft(keptFormat(id).key, saver.kept)
}

// 保存できていない分を、すべて控えて送る（画面を閉じる・隠すとき）
export function flushAll() {
  for (const saver of savers.values()) if (isDirty(saver)) void flush(saver)
}
