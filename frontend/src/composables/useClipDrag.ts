import { ref } from 'vue'
import { beatsToSteps, pxToBeats } from '../modules/timeline.ts'

// これより小さい動きは、ドラッグではなく押しただけとみなす（px）
const DRAG_THRESHOLD_PX = 3

export type ClipDragMode = 'move' | 'resize'

// ドラッグを終えたときの結果。steps は横に動かした量（マス。吸着前の小数）、trackId は離した位置の Track。
// moved が false なら、動かさずに押しただけ。copy は Alt（Mac は ⌥）を押していたか、fine は Shift を押していたか
export type ClipDragResult = { mode: ClipDragMode; steps: number; trackId: string | null; copy: boolean; fine: boolean; moved: boolean }

// Timeline の Clip の帯のドラッグ（動かす・右端で長さを変える）。pxPerBeat は今の拡大の度合い。
// ドラッグしている間は、動かした量（steps）と、Alt・Shift を押しているかを持つので、帯はそれで動いて見せる。
// 離した位置の Track は、レーンの data-track-id で見分ける
export function useClipDrag(pxPerBeat: () => number, onEnd: (result: ClipDragResult) => void) {
  const mode = ref<ClipDragMode | null>(null)
  const steps = ref(0)
  const copy = ref(false)
  const fine = ref(false)
  let startX = 0
  let moved = false

  function begin(event: PointerEvent, next: ClipDragMode) {
    if (event.button !== 0) return
    event.stopPropagation()
    mode.value = next
    startX = event.clientX
    steps.value = 0
    moved = false
    copy.value = event.altKey
    fine.value = event.shiftKey
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  }

  function update(event: PointerEvent) {
    if (!mode.value) return
    const dx = event.clientX - startX
    if (Math.abs(dx) > DRAG_THRESHOLD_PX) moved = true
    steps.value = beatsToSteps(pxToBeats(dx, pxPerBeat()))
    copy.value = event.altKey
    fine.value = event.shiftKey
  }

  function finish(event: PointerEvent) {
    if (!mode.value) return
    const result: ClipDragResult = {
      mode: mode.value,
      steps: steps.value,
      trackId: trackUnder(event.clientX, event.clientY),
      copy: copy.value,
      fine: fine.value,
      moved,
    }
    cancel()
    onEnd(result)
  }

  function cancel() {
    mode.value = null
    steps.value = 0
  }

  return { mode, steps, copy, fine, begin, update, finish, cancel }
}

// 画面の位置にある Track のレーンの ID。レーンの上でなければ null
function trackUnder(x: number, y: number): string | null {
  for (const element of document.elementsFromPoint(x, y)) {
    const lane = element.closest<HTMLElement>('[data-track-id]')
    if (lane) return lane.dataset.trackId ?? null
  }
  return null
}
