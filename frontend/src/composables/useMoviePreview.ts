import { computed, onBeforeUnmount, onMounted, type Ref, ref, watch } from 'vue'
import { type AudioClip, audioEnd, audioSourceAt, clipVolume, type VideoClip, videoAt, videoTotal } from '../modules/movie.ts'
import { musicVolumeAt } from '../modules/music.ts'

// 再生中に、要素の再生位置がこれよりずれたら合わせ直す（秒）
const DRIFT_SECONDS = 0.25
// 止まっているときに、要素の再生位置がこれよりずれていたら合わせ直す（秒）
const PAUSED_DRIFT_SECONDS = 0.001

// Movie の画面のプレビュー。タイムラインの再生位置（playhead）にある映像のクリップを video（画像なら画像）で見せ、
// 置いた音声を一緒に鳴らす。再生中は playhead を進め、止まっていれば playhead のコマを見せる。
// 再生中にほかのところが playhead を変えたら、そこから鳴らし直す。返す video に、見せる video の要素を入れる
export function useMoviePreview(
  playhead: Ref<number>,
  videoClips: Ref<VideoClip[]>,
  audioClips: Ref<AudioClip[]>,
  originalVolume: Ref<number>,
  // ファイルが無くなっている素材・動画の URL。その間は何も見せず、鳴らさない
  missingUrls: Ref<ReadonlySet<string>>,
) {
  const videoElement = ref<HTMLVideoElement | null>(null)
  const playing = ref(false)
  // 鳴らす音声の要素（音声のクリップごと）
  const audioElements = new Map<string, HTMLAudioElement>()
  let frame: number | null = null
  // 再生を始めた時刻（performance.now()）と、そのときの再生位置、最後に進めた再生位置
  let startedAt = 0
  let startedFrom = 0
  let reached = 0

  // 再生位置にある映像のクリップ。どれにもかからなければ null
  const current = computed(() => {
    const found = videoAt(videoClips.value, playhead.value)
    if (!found) return null
    const clip = videoClips.value[found.index]
    return clip ? { clip, offset: found.offset } : null
  })
  // 再生位置のクリップのファイルが無くなっているか
  const missing = computed(() => current.value !== null && missingUrls.value.has(current.value.clip.source.url))
  // 再生位置にあるのが画像なら、その URL
  const imageUrl = computed(() => (!missing.value && current.value?.clip.source.sourceSeconds === null ? current.value.clip.source.url : null))
  // 映像の長さ。できあがる動画は、ここで終わる
  const total = computed(() => videoTotal(videoClips.value))
  // 鳴らし終わる位置。映像の終わりより後ろの音声は、できあがる動画に入らないので鳴らさない（映像がまだ無ければ、音声の終わりまで）
  const end = computed(() => (total.value > 0 ? total.value : Math.max(...audioClips.value.map(audioEnd), 0)))

  // video 要素を、再生位置のコマに合わせる。play なら鳴らし、そうでなければ止める
  function syncVideo(play: boolean) {
    const element = videoElement.value
    if (!element) return
    const found = current.value
    if (!found || found.clip.source.sourceSeconds === null) {
      element.pause()
      return
    }
    if (missing.value) {
      // ファイルが戻ったときに読み直せるよう、読めなかったものを手放す
      element.pause()
      element.removeAttribute('src')
      return
    }
    const { clip, offset } = found
    const url = clip.source.url
    if (!element.src.endsWith(url)) element.src = url
    const target = clip.start + offset
    // 止まっていて位置が同じなら何もしない（掴んで映す位置を変えている間、同じコマを読み直し続けないように）
    if (Math.abs(element.currentTime - target) > (play ? DRIFT_SECONDS : PAUSED_DRIFT_SECONDS)) element.currentTime = target
    const volume = clipVolume(clip, originalVolume.value)
    element.volume = Math.min(1, volume)
    element.muted = volume <= 0
    if (play && element.paused) void element.play().catch(() => {})
    if (!play && !element.paused) element.pause()
  }

  // 音声の要素を、再生位置に合わせて鳴らす・止める
  function syncAudio(play: boolean) {
    const clips = audioClips.value.filter((clip) => !missingUrls.value.has(clip.url))
    const keys = new Set(clips.map((clip) => clip.key))
    for (const [key, element] of audioElements) {
      if (!keys.has(key)) {
        element.pause()
        audioElements.delete(key)
      }
    }
    for (const clip of clips) {
      let element = audioElements.get(clip.key)
      if (!element) {
        element = new Audio(clip.url)
        element.preload = 'auto'
        audioElements.set(clip.key, element)
      }
      // 繰り返すときは、1回分の終わりで頭に戻す（ずれを直すのと同じ仕組みで、位置を合わせ直す）
      const target = audioSourceAt(clip, playhead.value)
      if (!play || target === null) {
        if (!element.paused) element.pause()
        continue
      }
      if (element.paused || Math.abs(element.currentTime - target) > DRIFT_SECONDS) element.currentTime = target
      element.volume = Math.min(1, musicVolumeAt(clip, playhead.value, total.value))
      if (element.paused) void element.play().catch(() => {})
    }
  }

  function startFrom(seconds: number) {
    startedAt = performance.now()
    startedFrom = seconds
    reached = seconds
  }

  function tick() {
    // 進めたところと違えば、目盛りを押すなどで動かされている
    if (playhead.value !== reached) startFrom(playhead.value)
    playhead.value = startedFrom + (performance.now() - startedAt) / 1000
    reached = playhead.value
    if (playhead.value >= end.value) {
      playhead.value = end.value
      pause()
      return
    }
    syncVideo(true)
    syncAudio(true)
    frame = requestAnimationFrame(tick)
  }

  function play() {
    if (playing.value || end.value <= 0) return
    // 終わりまで鳴らしたあとなら、頭から鳴らす
    if (playhead.value >= end.value - 0.05) playhead.value = 0
    playing.value = true
    startFrom(playhead.value)
    frame = requestAnimationFrame(tick)
  }

  function pause() {
    playing.value = false
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    syncVideo(false)
    syncAudio(false)
  }

  function toggle() {
    if (playing.value) pause()
    else play()
  }

  // 止まっているときは、再生位置やクリップが変わるたびに、そのコマを見せる
  watch([playhead, videoClips, originalVolume, missingUrls], () => {
    if (!playing.value) syncVideo(false)
  })
  // 読めなかった音声の要素は、ファイルが戻ったときに作り直せるよう手放す
  watch(missingUrls, () => syncAudio(playing.value))

  // 自動保存から戻したタイムラインは、開いたときからクリップがあるので、最初のコマを見せる
  onMounted(() => syncVideo(false))

  onBeforeUnmount(() => {
    pause()
    audioElements.clear()
  })

  return { video: videoElement, playing, imageUrl, missing, current, play, pause, toggle }
}

export type MoviePreview = ReturnType<typeof useMoviePreview>
