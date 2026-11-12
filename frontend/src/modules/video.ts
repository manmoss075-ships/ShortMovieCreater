import type { VideoOrientation } from '../types/api.ts'

// 動画生成モデルが1回で作れる長さ（秒）。バックエンドの schemas/video.py と同じ値
export const MIN_SECONDS = 3
export const MAX_SECONDS = 15

// 画面で選べる動画の向き
export const ORIENTATIONS: { value: VideoOrientation; label: string; size: string; use: string }[] = [
  { value: 'vertical', label: '縦型', size: '9:16・1080×1920', use: 'リール、TikTok、YouTubeショート' },
  { value: 'horizontal', label: '横型', size: '16:9・1920×1080', use: '通常のYouTube動画など' },
]

// その長さ（秒）の動画を1回で作れるか
export function canGenerate(seconds: number): boolean {
  return seconds >= MIN_SECONDS && seconds <= MAX_SECONDS
}
