import { nextTick } from 'vue'
import { entryOf, parseScrollMemory, rememberScroll } from '../modules/scrollMemory.ts'

// 画面を移ったときの、ページのスクロールの位置。新しく開いた画面は先頭から見せ、
// 「戻る」「進む」と再読み込みでは、前に見ていた位置に戻す。
// どの画面も同じページ（window）をスクロールするので、ブラウザーに任せると、画面の中身が入れ替わる前に
// 位置を決めてしまう。そのため自分で覚えて戻す。履歴の1件ごとに番号を付け（history.state）、番号ごとに覚える

const STORAGE_KEY = 'scroll-positions'
// 「戻る」で開いた画面の中身（素材の一覧など）が読み込まれて、戻る先の高さになるのを待つ長さ（ミリ秒）
const RESTORE_WAIT_MS = 3000

function load(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

let memory = parseScrollMemory(load())
let entry = ''
// 位置をもう覚えて、次の画面に移る途中か
let leaving = false
// 中身が伸びるのを待っている途中なら、戻る先の位置と、待つのをやめる関数
let waiting: { top: number; stop: () => void } | null = null

// 今の位置を覚える。画面の中身が入れ替わると位置も変わるので、入れ替える前に呼ぶ
function remember() {
  if (leaving) return
  // 戻りきる前にまた移るなら、途中の位置ではなく、戻る先のほうを覚えておく
  memory = rememberScroll(memory, entry, waiting?.top ?? window.scrollY)
  waiting?.stop()
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory))
  } catch {
    // 残せなくても、再読み込みしなければ戻れる
  }
}

// なめらかに動かす設定（CSS の scroll-behavior）でも、すぐに動かす
function jump(top: number) {
  window.scrollTo({ top, behavior: 'instant' })
}

// 利用者がページを動かし始めたことの印
const USER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

// top の位置に戻す。まだ中身が短くて届かなければ、伸びるのを待つ。利用者が動かし始めたらやめる
function restore(top: number) {
  waiting?.stop()
  jump(top)
  if (window.scrollY >= top - 1) return
  const stop = () => {
    waiting = null
    observer.disconnect()
    clearTimeout(timer)
    for (const move of USER_MOVES) window.removeEventListener(move, stop)
  }
  const observer = new ResizeObserver(() => {
    jump(top)
    if (window.scrollY >= top - 1) stop()
  })
  const timer = setTimeout(stop, RESTORE_WAIT_MS)
  for (const move of USER_MOVES) window.addEventListener(move, stop, { passive: true })
  waiting = { top, stop }
  observer.observe(document.body)
}

// ボタンやリンクで次の画面へ移る直前に呼ぶ。URL を変える前に位置を覚え、入れ替わったらすぐ先頭を見せる
function leave() {
  remember()
  leaving = true
  void nextTick(() => {
    if (leaving) jump(0)
  })
}

// URL が変わって、画面を決めたあとに呼ぶ。番号の無い1件は新しく開いたものなので先頭から、あれば「戻る」「進む」なので前の位置から見せる
function arrive() {
  const known = entryOf(history.state)
  entry = known ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  if (known === null) history.replaceState({ entry }, '')
  leaving = false
  const top = memory[entry] ?? 0
  void nextTick(() => {
    if (!leaving) restore(top)
  })
}

// 履歴を増やさずに画面だけを入れ替えたとき、先頭から見せる
function toTop() {
  waiting?.stop()
  void nextTick(() => jump(0))
}

history.scrollRestoration = 'manual'
// 「戻る」「進む」では、画面を入れ替える（hashchange）前に届く
window.addEventListener('popstate', remember)
window.addEventListener('pagehide', remember)

export function useScrollMemory() {
  return { leave, arrive, toTop }
}
