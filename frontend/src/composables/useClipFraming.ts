import { computed, type CSSProperties, type Ref, ref } from 'vue'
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

type Size = { width: number; height: number }

// 要素の currentSrc と比べられるよう、URL を絶対の形にそろえる
function absoluteUrl(url: string): string {
  return new URL(url, window.location.href).href
}

// Movie のプレビューで、写真・動画を掴んで動かして映す位置を決め、ホイールで拡大・縮小する。
// current は再生位置にあるクリップ。動かすと、そのクリップを選んで framing を書き換える
export function useClipFraming(
  current: Ref<{ clip: VideoClip } | null>,
  orientation: Ref<MovieOrientation>,
  updateVideo: (key: string, next: VideoClip) => void,
  select: (key: string) => void,
) {
  // 読み込んだ写真・動画のもとの大きさ（URL ごと）。動画の要素は、写真を挟んで同じ動画に戻っても
  // 読み込み直さず、大きさの知らせも来ないので、一度分かった大きさは残しておく
  const sizes = ref<Record<string, Size>>({})
  // 掴んでいる間の、掴んだ位置と、そのときの framing
  let drag: { key: string; x: number; y: number; width: number; height: number; framing: ImageFraming } | null = null

  const currentClip = computed(() => current.value?.clip ?? null)
  // 再生位置にある写真・動画のもとの大きさ。読み込むまでは null
  const size = computed(() => (currentClip.value ? (sizes.value[absoluteUrl(currentClip.value.source.url)] ?? null) : null))

  // 写真・動画の置き方。framing があれば、できあがる動画と同じ計算で、プレビューの枠に対する割合で置く。
  // 無ければ CSS の既定（全体を収める）のまま
  const mediaStyle = computed<CSSProperties | undefined>(() => {
    const framing = currentClip.value?.framing
    if (!framing || !size.value) return undefined
    const canvas = MOVIE_CANVAS[orientation.value]
    const box = framedImageBox(size.value, canvas, framing)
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

  function setSize(url: string, width: number, height: number) {
    if (url && width > 0 && height > 0) sizes.value[url] = { width, height }
  }

  function onImageLoad(event: Event) {
    const image = event.target as HTMLImageElement
    setSize(image.currentSrc, image.naturalWidth, image.naturalHeight)
  }

  function onVideoLoad(event: Event) {
    const video = event.target as HTMLVideoElement
    setSize(video.currentSrc, video.videoWidth, video.videoHeight)
  }

  // 写真・動画を掴む（そのクリップを選ぶ）。初めて動かすときは、画面いっぱいに広げて真ん中を映すところから始める。
  // 押しただけで動かさなければ、映し方は変えない
  function onPointerDown(event: PointerEvent) {
    const clip = currentClip.value
    const frame = (event.currentTarget as HTMLElement | null)?.parentElement
    if (!clip || !size.value || !frame || event.button !== 0) return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    select(clip.key)
    const rect = frame.getBoundingClientRect()
    drag = { key: clip.key, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, framing: clip.framing ?? DEFAULT_FRAMING }
  }

  function onPointerMove(event: PointerEvent) {
    // 再生中に掴んだまま次のクリップへ進むと、離した知らせが届かないことがある。押していなければ、離したものとする
    if (event.buttons === 0) drag = null
    const clip = currentClip.value
    if (!drag || !clip || clip.key !== drag.key || !size.value) return
    const dx = (event.clientX - drag.x) / drag.width
    const dy = (event.clientY - drag.y) / drag.height
    const framing = dragFraming(drag.framing, size.value, MOVIE_CANVAS[orientation.value], dx, dy)
    updateVideo(clip.key, { ...clip, framing })
  }

  function onPointerUp() {
    drag = null
  }

  // ホイールで拡大・縮小する（ページはスクロールさせない）
  function onWheel(event: WheelEvent) {
    const clip = currentClip.value
    if (!clip) return
    event.preventDefault()
    const framing = clip.framing ?? DEFAULT_FRAMING
    select(clip.key)
    updateVideo(clip.key, { ...clip, framing: zoomFraming(framing, framing.zoom * WHEEL_ZOOM_BASE ** (-event.deltaY / 100)) })
  }

  return { mediaStyle, onImageLoad, onVideoLoad, onPointerDown, onPointerMove, onPointerUp, onWheel }
}
