import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { YoutubeApi, YoutubePlayer } from '../types/youtube.ts'
import { useLocale } from './useLocale.ts'

const API_URL = 'https://www.youtube.com/iframe_api'
// 範囲を再生している間、終わりに来たかを確かめる間隔（ミリ秒）
const RANGE_CHECK_MS = 100
const LOAD_FAILED = { en: 'Could not load the YouTube player.', ja: 'YouTube のプレーヤーを読み込めませんでした' }

// API のスクリプトは1回だけ読み込み、どのプレーヤーでも使い回す
let apiPromise: Promise<YoutubeApi> | null = null

function loadApi(): Promise<YoutubeApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  apiPromise ??= new Promise<YoutubeApi>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      if (window.YT) resolve(window.YT)
    }
    const script = document.createElement('script')
    script.src = API_URL
    script.async = true
    script.onerror = () => {
      apiPromise = null
      reject(new Error(LOAD_FAILED.en))
    }
    document.head.append(script)
  })
  return apiPromise
}

// container の中に、videoId の動画の埋め込みプレーヤーを置く。videoId が変われば置き直し、null なら片付ける
export function useYoutubePlayer(container: Ref<HTMLElement | null>, videoId: Ref<string | null>) {
  const { t } = useLocale()
  const ready = ref(false)
  const error = ref('')
  let player: YoutubePlayer | null = null
  let rangeTimer: ReturnType<typeof setInterval> | undefined

  function dispose() {
    clearInterval(rangeTimer)
    player?.destroy()
    player = null
    ready.value = false
  }

  watch(
    [container, videoId],
    async ([element, id]) => {
      dispose()
      error.value = ''
      if (!element || !id) return
      try {
        const api = await loadApi()
        // 待っている間に別の動画に変わっていたら、古いほうは作らない
        if (container.value !== element || videoId.value !== id) return
        // プレーヤーは渡した要素を iframe に置き換えるので、毎回新しい要素を渡す
        const target = document.createElement('div')
        element.replaceChildren(target)
        player = new api.Player(target, {
          videoId: id,
          width: '100%',
          height: '100%',
          // rel=0: 終わったあとに同じチャンネルの動画だけを勧める。playsinline: スマートフォンで全画面にしない
          playerVars: { rel: 0, playsinline: 1 },
          events: { onReady: () => (ready.value = true) },
        })
      } catch {
        // 失敗するのはスクリプトを読み込めなかったときだけなので、決まった文面を出す
        error.value = t(LOAD_FAILED)
      }
    },
    { immediate: true },
  )

  onBeforeUnmount(dispose)

  // その位置のコマを止めて見せる
  function seek(seconds: number) {
    if (!player || !ready.value) return
    clearInterval(rangeTimer)
    player.seekTo(seconds, true)
    player.pauseVideo()
  }

  // start から end までを再生して止まる
  function playRange(start: number, end: number) {
    if (!player || !ready.value) return
    clearInterval(rangeTimer)
    const current = player
    current.seekTo(start, true)
    current.playVideo()
    rangeTimer = setInterval(() => {
      if (current.getCurrentTime() >= end) {
        current.pauseVideo()
        clearInterval(rangeTimer)
      }
    }, RANGE_CHECK_MS)
  }

  // いま再生している位置（秒）
  function currentTime(): number | null {
    return player && ready.value ? player.getCurrentTime() : null
  }

  return { ready, error, seek, playRange, currentTime }
}
