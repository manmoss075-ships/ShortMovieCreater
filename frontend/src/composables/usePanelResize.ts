import { type Ref, ref } from 'vue'

// 下に貼り付けたパネルの上の縁をドラッグして、高さを変える。
// height は px で、null ならパネルの中身に合わせた高さ（CSS の max-height まで）
const MIN_HEIGHT = 80
// 上に残す高さ（ヘッダーと、少なくとも見せるプレビューの分）
const KEEP_ABOVE = 160

export function usePanelResize(panel: Ref<HTMLElement | null>) {
  const height = ref<number | null>(null)

  function start(event: PointerEvent) {
    const element = panel.value
    if (!element || event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const startY = event.clientY
    const startHeight = element.offsetHeight

    function move(moveEvent: PointerEvent) {
      const max = Math.max(MIN_HEIGHT, window.innerHeight - KEEP_ABOVE)
      // 上へ引っ張るほど高くする
      height.value = Math.round(Math.min(max, Math.max(MIN_HEIGHT, startHeight + startY - moveEvent.clientY)))
    }

    function end() {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
    }

    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }

  // 中身に合わせた高さに戻す
  function reset() {
    height.value = null
  }

  return { height, start, reset }
}
