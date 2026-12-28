import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'

// 戻せる回数の上限
const MAX_STEPS = 100
// ホイールがこれより長く止まったら、次のホイールは別の操作とみなす（ミリ秒）
const WHEEL_PAUSE_MS = 600

// 編集の状態を控えて、元に戻す・やり直す。
// read は今の状態をまとめて返し（中で読んだ ref が変わると、変更として控える）、write は状態を画面に戻し、same は中身が同じかを返す。
// 続けて変わったものは、cut() で区切るまで1回分にまとめる。何が変わったかは見ないので、どの項目の変更にも同じように効く
export function createEditHistory<T>(read: () => T, write: (state: T) => void, same: (a: T, b: T) => boolean) {
  // 戻す先・やり直す先。どちらも最後が次に使うもの
  const past = shallowRef<T[]>([])
  const future = shallowRef<T[]>([])
  // 最後に見た状態
  let settled = read()
  // 次の変更を、past の最後と同じ1回分に含めるか
  let open = false
  // 編集した・元に戻した・やり直した回数
  const moves = shallowRef(0)

  // 変わっていれば控える
  function note() {
    const now = read()
    if (same(now, settled)) return
    moves.value++
    if (!open) past.value = [...past.value, settled].slice(-MAX_STEPS)
    open = true
    future.value = []
    settled = now
  }

  // ここで区切る。次の変更からは別の1回分になる
  function cut() {
    note()
    // 動かして元の位置に戻したものは、戻すことが無いので数えない
    const last = past.value.at(-1)
    if (open && last !== undefined && same(last, settled)) past.value = past.value.slice(0, -1)
    open = false
  }

  // 足したものを、使わずに消したとき（空の字幕など）に呼ぶ。1つ前と同じ状態に戻っていれば、足した・消したの2回分を控えから除く
  function forgetRoundTrip() {
    note()
    const before = past.value.at(-2)
    if (before === undefined || !same(before, settled)) return
    past.value = past.value.slice(0, -2)
    open = false
  }

  // ここで区切り、このあと何もしていないかを返す関数を渡す。
  // 別の編集をしたり、元に戻したりすると false になる
  function markLatest(): () => boolean {
    cut()
    const marked = moves.value
    return () => moves.value === marked
  }

  // from の最後の状態に移り、今の状態を to に控える。移る先が無ければ false
  function step(from: typeof past, to: typeof past): boolean {
    cut()
    const target = from.value.at(-1)
    if (target === undefined) return false
    moves.value++
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, settled]
    settled = target
    write(target)
    return true
  }

  // 控えを捨てて、今の状態から始め直す（別の作品を開いたとき）。前の作品の状態には戻らない
  function reset() {
    past.value = []
    future.value = []
    settled = read()
    open = false
    moves.value++
  }

  watch(read, note)

  return {
    canUndo: computed(() => past.value.length > 0),
    canRedo: computed(() => future.value.length > 0),
    cut,
    forgetRoundTrip,
    markLatest,
    undo: () => step(past, future),
    redo: () => step(future, past),
    reset,
  }
}

// 文字を打つ欄（ブラウザーの「元に戻す」が効く欄）か。つまみ・色・チェックの欄は含めない
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement) return !['range', 'color', 'checkbox', 'radio', 'file', 'button'].includes(target.type)
  return target instanceof HTMLTextAreaElement || target.isContentEditable
}

// 画面の操作の切れ目で cut を呼ぶ。押してから離すまで（ドラッグ・つまみ）、キーを押し続けているあいだ、
// 文字の欄に入ってから出るまでが、それぞれ1回分になる。
// 部品の処理より先に区切れるよう、window で先に（capture で）受け取る
export function useEditCuts(cut: () => void) {
  let lastWheelAt = -Infinity

  function onPointer(event: PointerEvent) {
    // 打っている欄の中を押すのは、文字の続きを打つため
    if (event.target === document.activeElement && isTextField(event.target)) return
    cut()
  }

  function onKeydown(event: KeyboardEvent) {
    if (!event.repeat && !isTextField(event.target)) cut()
  }

  // ボタンから欄へ移るときは区切らない（字幕を入れて、続けて文字を打つのを1回分にする）
  function onFocusout(event: FocusEvent) {
    if (event.target instanceof HTMLElement && (event.target.matches('input, select, textarea') || event.target.isContentEditable)) cut()
  }

  // ホイールには始まりと終わりが無いので、間が空いたら区切る。編集に使うホイールの処理の前に呼ぶ
  function onEditWheel() {
    const now = performance.now()
    if (now - lastWheelAt > WHEEL_PAUSE_MS) cut()
    lastWheelAt = now
  }

  const pointerEvents = ['pointerdown', 'pointerup', 'pointercancel'] as const
  onMounted(() => {
    for (const name of pointerEvents) window.addEventListener(name, onPointer, true)
    window.addEventListener('keydown', onKeydown, true)
    window.addEventListener('focusout', onFocusout, true)
  })
  onBeforeUnmount(() => {
    for (const name of pointerEvents) window.removeEventListener(name, onPointer, true)
    window.removeEventListener('keydown', onKeydown, true)
    window.removeEventListener('focusout', onFocusout, true)
  })

  return { onEditWheel }
}
