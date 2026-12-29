import { onBeforeUnmount, onMounted, ref } from 'vue'

// ファイルを画面に落とす操作。どの画面でも、ブラウザーがファイルを開いてアプリから離れないようにし、
// 受け取る画面があれば、そこに渡す。受け取る画面は useFileDrop() で登録する。
// タイムラインのように、落とした位置を使う部品は、自分で受け取って preventDefault() する（ここでは二重に受け取らない）

type Target = {
  // いま受け取れるか（その画面を開いているか）
  active: () => boolean
  drop: (files: File[]) => void
}

const targets = new Set<Target>()
// ファイルを重ねていて、落とせば受け取れるか。「ここにドロップ」を出すのに使う
const dragging = ref(false)
// 画面の中のもの（一覧の絵など）をドラッグしている途中か。ブラウザーは絵のドラッグも「ファイル」と伝えてくるので、見分ける
let fromPage = false

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false
}

// 落としたものを受け取る画面。上にダイアログを開いている間は、後ろの画面には渡さない
function targetNow(): Target | null {
  if (fromPage || document.querySelector('dialog[open]')) return null
  return [...targets].find((target) => target.active()) ?? null
}

function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return
  // タイムラインが受け取るところ。落とす位置は、タイムラインが見せる
  if (event.defaultPrevented) {
    dragging.value = false
    return
  }
  // 止めないと、落としたファイルをブラウザーが開いてしまう
  event.preventDefault()
  dragging.value = targetNow() !== null
  if (event.dataTransfer) event.dataTransfer.dropEffect = dragging.value ? 'copy' : 'none'
}

function onDragLeave(event: DragEvent) {
  // 画面の外に出たときだけ（中の要素の間を移ったときは relatedTarget がある）
  if (event.relatedTarget === null) dragging.value = false
}

function onDrop(event: DragEvent) {
  dragging.value = false
  if (!hasFiles(event) || event.defaultPrevented) return
  event.preventDefault()
  const files = [...(event.dataTransfer?.files ?? [])]
  if (files.length > 0) targetNow()?.drop(files)
}

function onDragStart() {
  fromPage = true
}

function onDragEnd() {
  fromPage = false
  dragging.value = false
}

// ドラッグの間はマウスの動きが届かない。届いたなら、もう終わっている（ドラッグしていたものが途中で消えると、dragend は届かない。
// やめたときに dragleave が届かなくても、「ここにドロップ」を残さない）
function onPointerMove() {
  fromPage = false
  dragging.value = false
}

// アプリ全体で1回だけ呼ぶ（App.vue）
export function useFileDropGuard() {
  const listeners = { dragenter: onDragOver, dragover: onDragOver, dragleave: onDragLeave, drop: onDrop, dragstart: onDragStart, dragend: onDragEnd, pointermove: onPointerMove }
  onMounted(() => {
    for (const [type, listener] of Object.entries(listeners)) window.addEventListener(type, listener as EventListener)
  })
  onBeforeUnmount(() => {
    for (const [type, listener] of Object.entries(listeners)) window.removeEventListener(type, listener as EventListener)
  })
  return { dragging }
}

// active の間に落とされたファイルを、drop で受け取る。部品を外したら、受け取るのもやめる
export function useFileDrop(active: () => boolean, drop: (files: File[]) => void) {
  const target: Target = { active, drop }
  onMounted(() => targets.add(target))
  onBeforeUnmount(() => targets.delete(target))
  return { dragging }
}
