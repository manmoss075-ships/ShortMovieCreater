import { computed, type CSSProperties, type Ref, ref, watch } from 'vue'
import {
  DEFAULT_FRAMING,
  dragFraming,
  framedImageBox,
  type ImageFraming,
  MOVIE_CANVAS,
  type MovieOrientation,
  type VideoClip,
  zoomFraming,
} from '../modules/movie.ts'

// ホイール1目盛り（deltaY 100）で、拡大率を何倍にするか
const WHEEL_ZOOM_BASE = 1.1

// Movie のプレビューで、写真を掴んで動かして映す位置を決め、ホイールで拡大・縮小する。
// current は再生位置にあるクリップ（画像のときだけ動かせる）。動かすと、そのクリップを選んで framing を書き換える
export function useImageFraming(
  current: Ref<{ clip: VideoClip } | null>,
  orientation: Ref<MovieOrientation>,
  updateVideo: (key: string, next: VideoClip) => void,
  select: (key: string) => void,
) {
  // 表示している写真のもとの大きさ。読み込むまでは null
  const imageSize = ref<{ width: number; height: number } | null>(null)
  // 掴んでいる間の、掴んだ位置と、そのときの framing
  let drag: { key: string; x: number; y: number; width: number; height: number; framing: ImageFraming } | null = null

  const imageClip = computed(() => {
    const clip = current.value?.clip
    return clip && clip.source.sourceSeconds === null ? clip : null
  })
  // 写真が替わったら、大きさを読み直すまで、決めた位置で描かない
  watch(
    () => imageClip.value?.source.url,
    () => (imageSize.value = null),
  )

  // 写真の置き方。framing があれば、できあがる動画と同じ計算で、プレビューの枠に対する割合で置く。
  // 無ければ CSS の既定（全体を収める）のまま
  const imageStyle = computed<CSSProperties | undefined>(() => {
    const framing = imageClip.value?.framing
    if (!framing || !imageSize.value) return undefined
    const canvas = MOVIE_CANVAS[orientation.value]
    const box = framedImageBox(imageSize.value, canvas, framing)
    return {
      position: 'absolute',
      maxWidth: 'none',
      objectFit: 'fill',
      width: `${(box.width / canvas.width) * 100}%`,
      height: `${(box.height / canvas.height) * 100}%`,
      left: `${(-box.left / canvas.width) * 100}%`,
      top: `${(-box.top / canvas.height) * 100}%`,
    }
  })

  function onImageLoad(event: Event) {
    const image = event.target as HTMLImageElement
    imageSize.value = { width: image.naturalWidth, height: image.naturalHeight }
  }

  // 写真を掴む。初めて動かすときは、画面いっぱいに広げて真ん中を映すところから始める
  function onPointerDown(event: PointerEvent) {
    const clip = imageClip.value
    const frame = (event.currentTarget as HTMLElement | null)?.parentElement
    if (!clip || !imageSize.value || !frame || event.button !== 0) return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    select(clip.key)
    const rect = frame.getBoundingClientRect()
    drag = { key: clip.key, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, framing: clip.framing ?? DEFAULT_FRAMING }
    if (!clip.framing) updateVideo(clip.key, { ...clip, framing: DEFAULT_FRAMING })
  }

  function onPointerMove(event: PointerEvent) {
    const clip = imageClip.value
    if (!drag || !clip || clip.key !== drag.key || !imageSize.value) return
    const dx = (event.clientX - drag.x) / drag.width
    const dy = (event.clientY - drag.y) / drag.height
    const framing = dragFraming(drag.framing, imageSize.value, MOVIE_CANVAS[orientation.value], dx, dy)
    updateVideo(clip.key, { ...clip, framing })
  }

  function onPointerUp() {
    drag = null
  }

  // ホイールで拡大・縮小する（ページはスクロールさせない）
  function onWheel(event: WheelEvent) {
    const clip = imageClip.value
    if (!clip) return
    event.preventDefault()
    const framing = clip.framing ?? DEFAULT_FRAMING
    select(clip.key)
    updateVideo(clip.key, { ...clip, framing: zoomFraming(framing, framing.zoom * WHEEL_ZOOM_BASE ** (-event.deltaY / 100)) })
  }

  return { imageClip, imageStyle, onImageLoad, onPointerDown, onPointerMove, onPointerUp, onWheel }
}
