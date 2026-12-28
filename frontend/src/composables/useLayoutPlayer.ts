import { onBeforeUnmount, type Ref, ref, watch } from 'vue'

// 縦型のプレビューの中の <video> を、プレーヤーとして動かす。
// 再生位置は、時間指定の字幕をプレビューに重ねるのと、字幕の「開始」「終了」に入れるのに使う。
// 再生中は timeupdate（1秒に数回）では字幕の出入りが遅れて見えるので、画面の描き替えごとに位置を読む。
// stillSeconds を渡すと、中央は画像（動く映像が無い）として、その長さの時計で再生位置を進める
export function useLayoutPlayer(stillSeconds: Ref<number> | null = null) {
  const video = ref<HTMLVideoElement | null>(null)
  const currentTime = ref(0)
  // 動画の長さ（秒）。読み込めるまでは null
  const duration = ref<number | null>(null)
  const playing = ref(false)

  let frame = 0
  // 「この字幕の間を再生」で止める時刻。無ければ null
  let stopAt: number | null = null

  // ---- 画像のときの時計。再生を始めた時刻（performance.now()）と、そのときの再生位置
  let clockStart = 0
  let clockFrom = 0

  if (stillSeconds) {
    watch(
      stillSeconds,
      (seconds) => {
        duration.value = Number.isFinite(seconds) && seconds > 0 ? seconds : null
        if (duration.value !== null && currentTime.value > duration.value) currentTime.value = duration.value
      },
      { immediate: true },
    )
  }

  function stillTick() {
    const end = Math.min(duration.value ?? 0, stopAt ?? Infinity)
    const now = clockFrom + (performance.now() - clockStart) / 1000
    if (now >= end) {
      currentTime.value = end
      stopStill()
      return
    }
    currentTime.value = now
    frame = requestAnimationFrame(stillTick)
  }

  function playStill() {
    if (duration.value === null) return
    // 終わりにいるときは頭から
    if (currentTime.value >= duration.value) currentTime.value = 0
    clockStart = performance.now()
    clockFrom = currentTime.value
    playing.value = true
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(stillTick)
  }

  function stopStill() {
    playing.value = false
    stopAt = null
    cancelAnimationFrame(frame)
  }

  // ---- 動画のとき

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

  if (!stillSeconds) {
    watch(video, (next, previous) => {
      for (const [name, handler] of events) previous?.removeEventListener(name, handler)
      for (const [name, handler] of events) next?.addEventListener(name, handler)
      if (next) onMetadata()
    })
  }

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    for (const [name, handler] of events) video.value?.removeEventListener(name, handler)
  })

  function toggle() {
    if (stillSeconds) {
      if (playing.value) stopStill()
      else playStill()
      return
    }
    const element = video.value
    if (!element) return
    if (element.paused) void element.play()
    else element.pause()
  }

  // その位置（秒）へ移る。再生中なら、そのまま続けて再生する
  function seek(seconds: number) {
    if (stillSeconds) {
      currentTime.value = Math.min(Math.max(seconds, 0), duration.value ?? 0)
      clockStart = performance.now()
      clockFrom = currentTime.value
      return
    }
    const element = video.value
    if (!element) return
    const limit = duration.value ?? seconds
    element.currentTime = Math.min(Math.max(seconds, 0), limit)
    currentTime.value = element.currentTime
  }

  // start から end までを再生して止まる
  function playRange(start: number, end: number) {
    if (stillSeconds) {
      seek(start)
      playStill()
      stopAt = end
      return
    }
    const element = video.value
    if (!element) return
    seek(start)
    stopAt = end
    void element.play()
  }

  return { video, currentTime, duration, playing, toggle, seek, playRange }
}

export type LayoutPlayer = ReturnType<typeof useLayoutPlayer>
