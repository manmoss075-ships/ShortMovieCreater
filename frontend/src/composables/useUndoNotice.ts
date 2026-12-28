import { shallowRef, watch } from 'vue'
import { CANNOT_CONNECT } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import { restoreError } from '../modules/undo.ts'

// 知らせを出しておく時間（ミリ秒）
const SHOW_MS = 8000
// マウスやキーボードの位置が外れたあと・ダイアログを閉じたあとに、少なくとも出しておく時間（ミリ秒）
const MIN_LEFT_MS = 3000
// 時間が来たときにダイアログが開いていたら、閉じたかをこの間隔で見る（ミリ秒）
const DIALOG_CHECK_MS = 250
// 消したあと、次の削除を受け付けるまでの時間（ミリ秒）
const DELETE_GAP_MS = 500

// 元に戻せなかった理由。戻せたら null
type Failure = Localized | string | null

type Options = {
  // 「元に戻す」を押したときの処理
  undo: () => Failure | Promise<Failure>
  // もう戻してはいけなくなったか（あとから別の編集をしたなど）。true になったら知らせを消す
  stale?: () => boolean
  // 戻されないまま知らせが消えたときの処理
  onGone?: () => void
}

type UndoNotice = Options & {
  id: number
  message: Localized
  // 戻している途中か
  undoing: boolean
  failure: Failure
  // キーボードの操作で出たか。押したボタンは消えているので、「元に戻す」にキーボードの位置を移す
  byKeyboard: boolean
}

// 画面の下に出す「〇〇を削除しました」と「元に戻す」の知らせ。
// どの画面で消しても同じ場所に最後の1件だけを出すので、関数の外に1つだけ持つ
const notice = shallowRef<UndoNotice | null>(null)
let lastId = 0

// 最後の操作がキーボードだったか
let byKeyboard = false
window.addEventListener('keydown', () => (byKeyboard = true), true)
window.addEventListener('pointerdown', () => (byKeyboard = false), true)

// ---- 消すまでの時計

let timer: ReturnType<typeof setTimeout> | undefined
let startedAt = 0
let leftMs = 0
// 時間が来たが、ダイアログに隠れていて押せないので待っているか
let covered = false
// マウスが重なっている・キーボードの位置があるあいだは、時計を止める
const holds = { pointer: false, focus: false }

function run(ms: number) {
  clearTimeout(timer)
  leftMs = ms
  startedAt = performance.now()
  timer = setTimeout(onTime, ms)
}

function pause() {
  if (timer === undefined) return
  clearTimeout(timer)
  timer = undefined
  leftMs -= performance.now() - startedAt
}

function resume() {
  if (timer !== undefined || !notice.value || notice.value.undoing || holds.pointer || holds.focus) return
  run(Math.max(leftMs, MIN_LEFT_MS))
}

function onTime() {
  // ダイアログを開いているあいだは、後ろの知らせを押せない。閉じてから、押せる時間を残して消す
  if (document.querySelector('dialog[open]')) {
    covered = true
    timer = setTimeout(onTime, DIALOG_CHECK_MS)
  } else if (covered) {
    covered = false
    run(MIN_LEFT_MS)
  } else {
    close()
  }
}

function hold(by: keyof typeof holds, on: boolean) {
  holds[by] = on
  if (on) pause()
  else resume()
}

// ---- 出す・消す

// 今の知らせを next に入れ替える。戻されなかった前の知らせには、消えたことを伝える
function replace(next: UndoNotice | null) {
  const before = notice.value
  clearTimeout(timer)
  timer = undefined
  covered = false
  holds.pointer = false
  holds.focus = false
  notice.value = next
  // 戻している途中のものは、戻せなかったと分かってから伝える（undo）
  if (before && !before.undoing) before.onGone?.()
}

function show(message: Localized, options: Options) {
  replace({ ...options, id: ++lastId, message, undoing: false, failure: null, byKeyboard })
  shownAt = performance.now()
  run(SHOW_MS)
}

function close() {
  replace(null)
}

// 元に戻す。戻せたら知らせを消し、戻せなければ理由を出して、もう一度押せるようにする
async function undo() {
  const current = notice.value
  // 戻している間にもう一度押しても、2回は頼まない
  if (!current || current.undoing) return
  if (current.stale?.()) {
    close()
    return
  }
  pause()
  notice.value = { ...current, undoing: true, failure: null }
  const failure = await current.undo()
  // 戻している間に別のものを消していたら、その知らせはそのままにする
  if (notice.value?.id !== current.id) {
    if (failure !== null) current.onGone?.()
    return
  }
  if (failure === null) {
    close()
    return
  }
  notice.value = { ...current, undoing: false, failure }
  leftMs = SHOW_MS
  resume()
}

watch(
  () => notice.value?.stale?.() ?? false,
  (stale) => {
    if (stale) close()
  },
)

let deleting = false
let shownAt = -Infinity

// 削除を1つずつ行う。前の削除の途中か、終わってすぐなら何もしない。
// 確認を出さないので、ダブルクリックの2回目で、詰まって同じ場所に来た次のものまで消してしまわないようにする
async function oneByOne<T>(task: () => Promise<T>): Promise<T | undefined> {
  if (deleting || performance.now() - shownAt < DELETE_GAP_MS) return undefined
  deleting = true
  try {
    return await task()
  } finally {
    deleting = false
  }
}

// 削除したもの（url）をバックエンドで元に戻す。戻せたら、戻したものを onRestored に渡す
async function restoreItem<T>(url: string, onRestored: (item: T) => void | Promise<void>): Promise<Failure> {
  let body: unknown
  try {
    const res = await fetch(`${url}/restore`, { method: 'POST' })
    body = await res.json().catch(() => null)
    if (!res.ok) return restoreError(body, res.status)
  } catch {
    return CANNOT_CONNECT
  }
  await onRestored(body as T)
  return null
}

// 削除したことを知らせて、すぐ元に戻せるようにする
export function useUndoNotice() {
  return { notice, show, undo, hold, restoreItem, oneByOne }
}
