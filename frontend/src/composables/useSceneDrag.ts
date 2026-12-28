import { onBeforeUnmount, ref } from 'vue'

// これより動かしたら、押したのではなく掴んで動かしたとみなす（px）
const DRAG_THRESHOLD_PX = 5
// 掴んだまま一覧の端に近づけたら、一覧をスクロールする（px）
const EDGE_PX = 48
const EDGE_SCROLL_PX = 8

// 左の「流れ」で、場面を掴んで上下に並べ替える。
// itemsOf は並び順の場面の要素、scroller はスクロールする一覧。離したところの境目（0〜場面の数）を move に渡す
export function useSceneDrag(itemsOf: () => HTMLElement[], scroller: () => HTMLElement | null, move: (from: number, slot: number) => void) {
  // 掴んでいる場面の番号と、入れ先の境目。掴んでいなければ null
  const dragging = ref<{ index: number; slot: number } | null>(null)
  let stop = () => {}

  function slotAt(y: number): number {
    return itemsOf().filter((item) => {
      const box = item.getBoundingClientRect()
      return y > box.top + box.height / 2
    }).length
  }

  // 動かさずに離したら onClick
  function start(event: PointerEvent, index: number, onClick: () => void) {
    if (event.button !== 0) return
    stop()
    let y = event.clientY
    let frame = 0

    const follow = () => {
      const list = scroller()
      if (dragging.value && list) {
        const box = list.getBoundingClientRect()
        if (y < box.top + EDGE_PX) list.scrollTop -= EDGE_SCROLL_PX
        else if (y > box.bottom - EDGE_PX) list.scrollTop += EDGE_SCROLL_PX
        dragging.value = { index, slot: slotAt(y) }
      }
      frame = requestAnimationFrame(follow)
    }
    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      y = next.clientY
      if (dragging.value || Math.abs(y - event.clientY) < DRAG_THRESHOLD_PX) return
      dragging.value = { index, slot: slotAt(y) }
      frame = requestAnimationFrame(follow)
    }
    const onUp = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      const dropped = dragging.value
      stop()
      if (next.type !== 'pointerup') return
      if (dropped) move(index, slotAt(next.clientY))
      else onClick()
    }
    // Esc で、動かすのをやめる
    const onKey = (next: KeyboardEvent) => {
      if (next.key !== 'Escape' || !dragging.value) return
      next.preventDefault()
      next.stopPropagation()
      stop()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('keydown', onKey, true)
    stop = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('keydown', onKey, true)
      dragging.value = null
      stop = () => {}
    }
  }

  onBeforeUnmount(() => stop())

  return { dragging, start }
}
