import { onBeforeUnmount, ref, watch } from 'vue'

// 縦型のプレビューの中の <video> を、プレーヤーとして動かす。
// 再生位置は、時間指定の字幕をプレビューに重ねるのと、字幕の「開始」「終了」に入れるのに使う。
// 再生中は timeupdate（1秒に数回）では字幕の出入りが遅れて見えるので、画面の描き替えごとに位置を読む
export function useLayoutPlayer() {
  const video = ref<HTMLVideoElement | null>(null)
  const currentTime = ref(0)
  // 動画の長さ（秒）。読み込めるまでは null
  const duration = ref<number | null>(null)
  const playing = ref(false)

  let frame = 0
  // 「この字幕の間を再生」で止める時刻。無ければ null
  let stopAt: number | null = null

  function tick() {
    const element = video.value
    if (!element) return
    currentTime.value = element.currentTime
    if (stopAt !== null && element.currentTime >= stopAt) {
      element.pause()
      stopAt = null
    }
    if (!element.paused) frame = requestAnimationFrame(tick)
  }

  const onPlay = () => {
    playing.value = true
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(tick)
  }
  const onPause = () => {
    playing.value = false
    stopAt = null
    cancelAnimationFrame(frame)
    tick()
  }
  const onTime = () => {
    if (video.value) currentTime.value = video.value.currentTime
  }
  const onMetadata = () => {
    const seconds = video.value?.duration
    duration.value = seconds !== undefined && Number.isFinite(seconds) ? seconds : null
  }
  const events: [string, () => void][] = [
    ['play', onPlay],
    ['pause', onPause],
    ['ended', onPause],
    ['seeked', onTime],
    ['timeupdate', onTime],
    ['loadedmetadata', onMetadata],
  ]

  watch(video, (next, previous) => {
    for (const [name, handler] of events) previous?.removeEventListener(name, handler)
    for (const [name, handler] of events) next?.addEventListener(name, handler)
    if (next) onMetadata()
  })

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    for (const [name, handler] of events) video.value?.removeEventListener(name, handler)
  })

  function toggle() {
    const element = video.value
    if (!element) return
    if (element.paused) void element.play()
    else element.pause()
  }

  // その位置（秒）へ移る。再生中なら、そのまま続けて再生する
  function seek(seconds: number) {
    const element = video.value
    if (!element) return
    const limit = duration.value ?? seconds
    element.currentTime = Math.min(Math.max(seconds, 0), limit)
    currentTime.value = element.currentTime
  }

  // start から end までを再生して止まる
  function playRange(start: number, end: number) {
    const element = video.value
    if (!element) return
    seek(start)
    stopAt = end
    void element.play()
  }

  return { video, currentTime, duration, playing, toggle, seek, playRange }
}

export type LayoutPlayer = ReturnType<typeof useLayoutPlayer>
