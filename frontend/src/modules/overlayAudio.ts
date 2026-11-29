import type { Asset } from '../types/api.ts'
import { type ExportLength, MAX_EXPORT_SECONDS, patternSeconds } from './beat.ts'

// 重ねる音声の音量（%）の上限。バックエンドの OverlayAudio.volume の上限（2倍）に合わせる
export const MAX_AUDIO_VOLUME_PERCENT = 200
// 長さの分からない動画に重ねるビートの長さ（秒）の目安。これを繰り返して使う
const BEAT_LOOP_TARGET_SECONDS = 60

// 重ねる音声の重ね方。音量は %（100 でそのまま）
export type OverlayAudioSettings = {
  volume: number
  keepOriginal: boolean
  loop: boolean
  startSeconds: number
}

export function defaultOverlayAudioSettings(): OverlayAudioSettings {
  return { volume: 100, keepOriginal: true, loop: false, startSeconds: 0 }
}

// 依頼に付ける audio。音声を選んでいなければ null
export function overlayAudioBody(asset: Asset | null, settings: OverlayAudioSettings) {
  if (!asset) return null
  return {
    asset_id: asset.id,
    volume: settings.volume / 100,
    keep_original: settings.keepOriginal,
    loop: settings.loop,
    start_seconds: Math.max(Number.isFinite(settings.startSeconds) ? settings.startSeconds : 0, 0),
  }
}

// ビートを、重ねる音声として書き出す長さ。
// 重ねる動画の長さ（targetSeconds）が分かり、書き出せる長さなら、その長さ（少し余裕を持たせる）にする。
// 分からない・長すぎるなら、パターンを何回か繰り返した長さにして、繰り返して重ねる（loop）
export function beatRenderLength(
  targetSeconds: number | null,
  bpm: number,
  bars: number,
): { length: ExportLength; loop: boolean } {
  if (targetSeconds !== null && targetSeconds > 0 && targetSeconds + 1 <= MAX_EXPORT_SECONDS) {
    return { length: { mode: 'seconds', seconds: Math.ceil(targetSeconds) + 1 }, loop: false }
  }
  const times = Math.max(1, Math.floor(BEAT_LOOP_TARGET_SECONDS / patternSeconds(bpm, bars)))
  return { length: { mode: 'repeat', times }, loop: true }
}

// プレビューで動画の time 秒目にいるとき、重ねる音声の何秒目を鳴らすか。
// 音声が終わっていて繰り返さないなら null。duration（音声の長さ）が分からなければ、そのまま進める
export function overlayAudioPosition(
  time: number,
  settings: OverlayAudioSettings,
  duration: number | null,
): number | null {
  const start = Math.max(settings.startSeconds, 0)
  const position = start + time
  if (duration === null || position < duration) return position
  const span = duration - start
  if (!settings.loop || span <= 0) return null
  return start + ((position - start) % span)
}
