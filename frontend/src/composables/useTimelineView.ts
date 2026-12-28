import { computed, nextTick, ref, type Ref } from 'vue'
import { barsToPx, DEFAULT_PX_PER_BEAT, rulerTicks, zoomBy, zoomScrollLeft } from '../modules/timeline.ts'

// Beat Editor の Timeline の見え方（拡大・縮小と横スクロール）。
// scroller は、横にスクロールする要素。headWidth は、その中で左に貼り付けている見出しの列の幅（px）。
// 拡大・縮小しても、基準にした位置（ホイールならマウスの下、ボタンなら表示している範囲の真ん中）の時刻は動かさない
export function useTimelineView(totalBars: Ref<number>, scroller: Ref<HTMLElement | null>, headWidth: Ref<number>) {
  const pxPerBeat = ref(DEFAULT_PX_PER_BEAT)

  // 時間の部分（見出しの列を除く）の幅
  const contentWidth = computed(() => barsToPx(totalBars.value, pxPerBeat.value))
  const ticks = computed(() => rulerTicks(totalBars.value, pxPerBeat.value))

  // 1拍の幅を next にする。anchorX は、時間の部分の表示している範囲の左端からの px
  async function setZoom(next: number, anchorX?: number) {
    const element = scroller.value
    const from = pxPerBeat.value
    if (next === from) return
    const visible = element ? element.clientWidth - headWidth.value : 0
    const anchor = anchorX ?? Math.max(visible, 0) / 2
    const scrollLeft = element ? zoomScrollLeft(element.scrollLeft, anchor, from, next) : 0
    pxPerBeat.value = next
    // 幅が変わってから、スクロールの位置を合わせる
    await nextTick()
    if (element) element.scrollLeft = scrollLeft
  }

  function zoomIn() {
    void setZoom(zoomBy(pxPerBeat.value, 1))
  }

  function zoomOut() {
    void setZoom(zoomBy(pxPerBeat.value, -1))
  }

  function resetZoom() {
    void setZoom(DEFAULT_PX_PER_BEAT)
  }

  // Ctrl（Mac は ⌘）を押しながらのホイールで、マウスの下を中心に拡大・縮小する。
  // ほかのホイールは、ブラウザーのスクロールのままにする（Shift で横スクロール）
  function onWheel(event: WheelEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.deltaY === 0) return
    event.preventDefault()
    const element = scroller.value
    const left = element ? element.getBoundingClientRect().left + headWidth.value : 0
    void setZoom(zoomBy(pxPerBeat.value, event.deltaY < 0 ? 1 : -1), Math.max(event.clientX - left, 0))
  }

  return { pxPerBeat, contentWidth, ticks, setZoom, zoomIn, zoomOut, resetZoom, onWheel }
}

export type TimelineView = ReturnType<typeof useTimelineView>
