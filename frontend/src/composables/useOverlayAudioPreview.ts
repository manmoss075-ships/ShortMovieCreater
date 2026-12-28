import { onBeforeUnmount, watch } from 'vue'
import { overlayAudioPosition } from '../modules/overlayAudio.ts'
import type { LayoutPlayer } from './useLayoutPlayer.ts'
import type { OverlayAudio } from './useOverlayAudio.ts'

// 再生位置がこれ以上ずれたら、重ねる音声の位置を合わせ直す（秒）
const DRIFT_SECONDS = 0.25

// 縦型のプレビューで、重ねる音声を動画と一緒に鳴らす。
// 動画の再生・一時停止・位置の移動に合わせ、音量ともとの音を残すかも反映する
// （ブラウザーの音量は 100% までなので、それより大きくしても 100% で鳴らす）
export function useOverlayAudioPreview(player: LayoutPlayer, overlay: OverlayAudio) {
  const audio = new Audio()
  audio.preload = 'auto'

  function duration(): number | null {
    return Number.isFinite(audio.duration) ? audio.duration : null
  }

  // 動画の今の位置に、音声の位置を合わせる。force でなければ、ずれが大きいときだけ動かす
  function align(force: boolean) {
    if (!overlay.asset.value) return
    const position = overlayAudioPosition(player.currentTime.value, overlay.settings.value, duration())
    if (position === null) {
      audio.pause()
      return
    }
    if (force || Math.abs(audio.currentTime - position) > DRIFT_SECONDS) audio.currentTime = position
    if (player.playing.value && audio.paused) void audio.play().catch(() => {})
  }

  watch(
    () => overlay.asset.value?.url,
    (url) => {
      audio.pause()
      if (url) {
        audio.src = url
        audio.load()
      } else {
        audio.removeAttribute('src')
      }
    },
    { immediate: true },
  )

  watch(
    () => overlay.settings.value.volume,
    (volume) => {
      audio.volume = Math.min(Math.max(volume / 100, 0), 1)
    },
    { immediate: true },
  )

  // 音声だけにするときは、動画の音を消して聞かせる
  watch(
    [() => overlay.asset.value, () => overlay.settings.value.keepOriginal, player.video],
    ([asset, keepOriginal, video]) => {
      if (video) video.muted = asset !== null && !keepOriginal
    },
    { immediate: true },
  )

  watch(player.playing, (playing) => {
    if (playing) align(true)
    else audio.pause()
  })

  // 再生中のずれと、止めている間の位置の移動に合わせる
  watch(player.currentTime, () => align(!player.playing.value))
  watch(
    () => [overlay.settings.value.startSeconds, overlay.settings.value.loop],
    () => align(true),
  )

  onBeforeUnmount(() => {
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
  })
}
