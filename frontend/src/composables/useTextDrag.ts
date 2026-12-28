import { onBeforeUnmount } from 'vue'
import { type CaptionPosition, clampCaptionPosition } from '../modules/movie.ts'

// これより動かしたら、押したのではなく掴んで動かしたとみなす（px）
const DRAG_THRESHOLD_PX = 3

// プレビューに重ねた文字を掴んで動かし、真ん中を置く場所を決める。
// 動かすと置き方が変わって要素が作り直されることがあるので、離すまで window で受け取る
export function useTextDrag() {
  let stop = () => {}

  // element（文字のかたまり）を掴む。frame はプレビューの枠。動かさずに離したら onClick
  function start(event: PointerEvent, element: HTMLElement, frame: HTMLElement, onMove: (position: CaptionPosition) => void, onClick: () => void) {
    if (event.button !== 0) return
    stop()
    const area = frame.getBoundingClientRect()
    const box = element.getBoundingClientRect()
    if (area.width === 0 || area.height === 0) return
    const half = { x: box.width / 2 / area.width, y: box.height / 2 / area.height }
    // かたまりの真ん中から、掴んだ位置までのずれ
    const dx = event.clientX - (box.left + box.width / 2)
    const dy = event.clientY - (box.top + box.height / 2)
    let moved = false

    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      moved ||= Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) >= DRAG_THRESHOLD_PX
      if (!moved) return
      onMove(clampCaptionPosition({ x: (next.clientX - dx - area.left) / area.width, y: (next.clientY - dy - area.top) / area.height }, half))
    }
    const up = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      stop()
      if (!moved && next.type === 'pointerup') onClick()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      stop = () => {}
    }
  }

  onBeforeUnmount(() => stop())

  return { start }
}
