import { computed, type CSSProperties, type Ref } from 'vue'
import {
  clampCaptionPosition,
  MOVIE_CANVAS,
  MOVIE_CAPTION,
  type MovieOrientation,
  type SubtitleClip,
} from '../modules/movie.ts'

// Movie のプレビューに重ねる字幕。できあがる動画（layout.render_caption）と同じ位置・大きさに置き、
// 掴んで動かすと、その字幕を選んで置く場所（position）を書き換える。
// current は再生位置の字幕（無ければ null）
export function useCaptionDrag(
  current: Ref<SubtitleClip | null>,
  orientation: Ref<MovieOrientation>,
  updateSubtitle: (key: string, next: SubtitleClip) => void,
  select: (key: string) => void,
) {
  // 掴んでいる間の、字幕のかたまりの真ん中から掴んだ位置までのずれ（px）
  let drag: { key: string; dx: number; dy: number } | null = null

  // 位置と大きさ。できあがる動画のピクセルを、プレビューの幅・高さに対する割合にする
  const captionStyle = computed<CSSProperties>(() => {
    const canvas = MOVIE_CANVAS[orientation.value]
    const layout = MOVIE_CAPTION[orientation.value]
    const fontSize = `${(layout.size / canvas.width) * 100}cqw`
    const position = current.value?.position
    if (!position) {
      // 決めていなければ、下寄りの真ん中。行は下からそろえる
      return {
        fontSize,
        bottom: `${(layout.marginBottom / canvas.height) * 100}%`,
        left: `${(layout.paddingX / canvas.width) * 100}%`,
        right: `${(layout.paddingX / canvas.width) * 100}%`,
      }
    }
    // 決めていれば、かたまりの真ん中をそこに置く。折り返す幅は、決めていないときと同じ
    return {
      fontSize,
      left: `${position.x * 100}%`,
      top: `${position.y * 100}%`,
      width: 'max-content',
      maxWidth: `${((canvas.width - layout.paddingX * 2) / canvas.width) * 100}%`,
      transform: 'translate(-50%, -50%)',
    }
  })

  function onPointerDown(event: PointerEvent) {
    const clip = current.value
    if (!clip || event.button !== 0) return
    event.preventDefault()
    const element = event.currentTarget as HTMLElement
    element.setPointerCapture(event.pointerId)
    const box = element.getBoundingClientRect()
    drag = { key: clip.key, dx: event.clientX - (box.left + box.width / 2), dy: event.clientY - (box.top + box.height / 2) }
    select(clip.key)
  }

  function onPointerMove(event: PointerEvent) {
    const clip = current.value
    if (!drag || !clip || clip.key !== drag.key) return
    const element = event.currentTarget as HTMLElement
    const frame = element.parentElement?.getBoundingClientRect()
    if (!frame || frame.width === 0 || frame.height === 0) return
    const box = element.getBoundingClientRect()
    const position = clampCaptionPosition(
      { x: (event.clientX - drag.dx - frame.left) / frame.width, y: (event.clientY - drag.dy - frame.top) / frame.height },
      { x: box.width / 2 / frame.width, y: box.height / 2 / frame.height },
    )
    updateSubtitle(clip.key, { ...clip, position })
  }

  function onPointerUp() {
    drag = null
  }

  return { captionStyle, onPointerDown, onPointerMove, onPointerUp }
}
