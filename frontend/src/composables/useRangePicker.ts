import { computed, onBeforeUnmount, type Ref, ref } from 'vue'
import { type ClipRange, firstRange, moveEdge, moveRange, playFrom, rangeLimit, rangesTotal, rangeToAdd } from '../modules/clipRange.ts'

// 掴んでいるところ。端（start・end）か、範囲の真ん中（move）
export type RangeGrip = 'start' | 'end' | 'move'
type PickedRange = ClipRange & { key: number }

// これより動かしたら、押した（そこを映す）のではなくドラッグとみなす（px）
const DRAG_THRESHOLD_PX = 3

// 「使うところを選ぶ」画面の状態。video は大きなプレビュー、pxPerSecond は帯の1秒の幅。
// source.initial があればその範囲から始め、無ければ頭から30秒にする
export function useRangePicker(
  video: Ref<HTMLVideoElement | null>,
  pxPerSecond: Ref<number>,
  source: { seconds: number; initial: ClipRange | null; maxRanges: number },
) {
  const limit = rangeLimit(source.seconds)
  const initial = source.initial ?? firstRange(limit)
  let lastKey = 0
  const ranges = ref<PickedRange[]>([{ key: lastKey, start: initial.start, end: Math.min(initial.end, limit) }])
  const activeKey = ref(lastKey)
  // 大きなプレビューが映している位置（もとの動画の秒）
  const at = ref(initial.start)
  const playing = ref(false)
  const dragging = ref(false)

  const total = computed(() => rangesTotal(ranges.value))
  const added = computed(() => (ranges.value.length < source.maxRanges ? rangeToAdd(ranges.value, at.value, limit) : null))

  function indexOf(key: number): number {
    return ranges.value.findIndex((range) => range.key === key)
  }

  // ---- 大きなプレビュー

  // シークしている間に頼まれた、次に映す位置。続けて動かしても、いちばん新しい位置だけを映す
  let wanted: number | null = null

  function show(seconds: number) {
    at.value = Math.min(Math.max(seconds, 0), limit)
    const element = video.value
    if (!element) return
    if (element.seeking) wanted = at.value
    else element.currentTime = at.value
  }

  function onSeeked() {
    if (wanted === null || !video.value) return
    video.value.currentTime = wanted
    wanted = null
  }

  // ---- 選んだところだけを続けて再生する

  let playingKey = 0
  let frame = 0

  function pause() {
    playing.value = false
    cancelAnimationFrame(frame)
    video.value?.pause()
  }

  function start() {
    // 読み込めない、ブラウザーに止められたときは、止まった状態に戻す（続けて押したときの中断も含む）
    video.value?.play().catch(() => pause())
  }

  function follow() {
    const element = video.value
    const index = indexOf(playingKey)
    const range = ranges.value[index]
    if (!playing.value || !element || !range) return
    if (!element.seeking && wanted === null) {
      at.value = Math.min(element.currentTime, range.end)
      if (element.currentTime >= range.end || element.ended) {
        const next = ranges.value[index + 1]
        if (!next) {
          pause()
          show(range.end)
          return
        }
        playingKey = next.key
        show(next.start)
        // もとの終わりまで流れて止まっていることがある
        if (element.paused) start()
      }
    }
    frame = requestAnimationFrame(follow)
  }

  function togglePlay() {
    if (playing.value) {
      pause()
      return
    }
    const from = playFrom(ranges.value, at.value)
    const range = from && ranges.value[from.index]
    if (!from || !range) return
    playingKey = range.key
    playing.value = true
    show(from.at)
    start()
    frame = requestAnimationFrame(follow)
  }

  // ---- 範囲を動かす

  function setEdge(key: number, edge: 'start' | 'end', seconds: number) {
    const index = indexOf(key)
    ranges.value = moveEdge(ranges.value, index, edge, seconds, limit)
    const range = ranges.value[index]
    if (range) show(range[edge])
  }

  // 端をキーで delta 秒だけ動かす
  function nudge(key: number, edge: 'start' | 'end', delta: number) {
    pause()
    activeKey.value = key
    const range = ranges.value[indexOf(key)]
    if (range) setEdge(key, edge, range[edge] + delta)
  }

  // 端か真ん中を掴む。離すまで、動かした分だけ範囲を動かし、その位置を映す。
  // 真ん中を動かさずに離したら、押した位置（pressedAt 秒目）を映す
  function grab(event: PointerEvent, key: number, grip: RangeGrip, pressedAt: number) {
    const from = ranges.value[indexOf(key)]
    if (event.button !== 0 || !from) return
    const element = event.currentTarget as HTMLElement
    element.setPointerCapture(event.pointerId)
    pause()
    activeKey.value = key
    const x = event.clientX

    const onMove = (move: PointerEvent) => {
      const dx = move.clientX - x
      if (!dragging.value && Math.abs(dx) < DRAG_THRESHOLD_PX) return
      dragging.value = true
      const delta = dx / pxPerSecond.value
      if (grip !== 'move') {
        setEdge(key, grip, from[grip] + delta)
        return
      }
      const index = indexOf(key)
      ranges.value = moveRange(ranges.value, index, from.start + delta, limit)
      const range = ranges.value[index]
      if (range) show(range.start)
    }
    const onEnd = (end: PointerEvent) => {
      element.removeEventListener('pointermove', onMove)
      element.removeEventListener('pointerup', onEnd)
      element.removeEventListener('pointercancel', onEnd)
      if (!dragging.value && end.type === 'pointerup') show(grip === 'move' ? pressedAt : from[grip])
      dragging.value = false
    }
    element.addEventListener('pointermove', onMove)
    element.addEventListener('pointerup', onEnd)
    element.addEventListener('pointercancel', onEnd)
  }

  // 選んでいないところを押したら、そこを映す（「もう1か所選ぶ」は、映しているところから足す）
  function seek(seconds: number) {
    pause()
    show(seconds)
  }

  function activate(key: number) {
    const range = ranges.value[indexOf(key)]
    if (!range) return
    pause()
    activeKey.value = key
    show(range.start)
  }

  function add() {
    if (!added.value) return
    pause()
    lastKey += 1
    const range = { key: lastKey, ...added.value }
    ranges.value = [...ranges.value, range].sort((a, b) => a.start - b.start)
    activeKey.value = range.key
    show(range.start)
  }

  // 範囲を外す。最後の1つは外せない
  function remove(key: number) {
    if (ranges.value.length <= 1) return
    pause()
    ranges.value = ranges.value.filter((range) => range.key !== key)
    if (activeKey.value === key) activeKey.value = ranges.value[0]?.key ?? 0
  }

  onBeforeUnmount(pause)

  return {
    limit,
    ranges,
    activeKey,
    at,
    playing,
    dragging,
    total,
    canAdd: computed(() => added.value !== null),
    onSeeked,
    togglePlay,
    nudge,
    grab,
    seek,
    activate,
    add,
    remove,
  }
}
