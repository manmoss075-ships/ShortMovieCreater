import { computed, type CSSProperties, type Ref } from 'vue'
import { DEFAULT_FRAMING, dragFraming, framedImageBox, type ImageFraming, zoomFraming } from '../modules/movie.ts'

// ホイール1目盛り（deltaY 100）で、拡大率を何倍にするか
const WHEEL_ZOOM_BASE = 1.1
// これより動かしたら、押して離しただけ（再生・一時停止）ではなく掴んで動かしたとみなす（px）
const DRAG_THRESHOLD_PX = 3

// Shorts のプレビューで、中央の動画（画像）を掴んで動かすと映す位置が、ホイールで拡大率が変わる。
// framing は映し方（null なら枠に収める）。size はもとの大きさ（読み込むまでは null）。
// area は映す枠の大きさ（画面いっぱいなら 1080×1920、そうでなければ中央の枠）、scale はプレビューを縮めている倍率。
// 位置と大きさは、できあがる動画と同じ計算（framedImageBox。バックエンドは media.framed_image_box）で決める
export function useLayoutFraming(
  framing: Ref<ImageFraming | null>,
  size: Ref<{ width: number; height: number } | null>,
  area: Ref<{ width: number; height: number }>,
  scale: Ref<number>,
) {
  let drag: { x: number; y: number; framing: ImageFraming; moved: boolean } | null = null
  // 直前の押して離したのが、掴んで動かしたものだったか（そのときは再生・一時停止しない）
  let dragged = false

  // 中央の動画（画像）の置き方。framing が無ければ CSS の既定のまま
  const mediaStyle = computed<CSSProperties | undefined>(() => {
    if (!framing.value || !size.value) return undefined
    const box = framedImageBox(size.value, area.value, framing.value)
    return {
      position: 'absolute',
      maxWidth: 'none',
      objectFit: 'fill',
      width: `${box.width}px`,
      height: `${box.height}px`,
      left: `${-box.left}px`,
      top: `${-box.top}px`,
    }
  })

  function onPointerDown(event: PointerEvent) {
    if (!size.value || event.button !== 0) return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    drag = { x: event.clientX, y: event.clientY, framing: framing.value ?? DEFAULT_FRAMING, moved: false }
  }

  function onPointerMove(event: PointerEvent) {
    if (!drag || !size.value) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
    drag.moved = true
    // 画面の px を、プレビューの縮める前（1080 幅）の px にし、枠に対する割合にする
    const factor = scale.value > 0 ? 1 / scale.value : 1
    framing.value = dragFraming(
      drag.framing,
      size.value,
      area.value,
      (dx * factor) / area.value.width,
      (dy * factor) / area.value.height,
    )
  }

  function onPointerUp() {
    dragged = drag?.moved ?? false
    drag = null
  }

  // 押して離しただけなら true（再生・一時停止に使う）
  function wasClick(): boolean {
    const result = !dragged
    dragged = false
    return result
  }

  // ホイールで拡大・縮小する（ページはスクロールさせない）
  function onWheel(event: WheelEvent) {
    if (!size.value) return
    event.preventDefault()
    const current = framing.value ?? DEFAULT_FRAMING
    framing.value = zoomFraming(current, current.zoom * WHEEL_ZOOM_BASE ** (-event.deltaY / 100))
  }

  return { mediaStyle, onPointerDown, onPointerMove, onPointerUp, onWheel, wasClick }
}
