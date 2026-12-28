import type { NarratorVoice, Video, VideoKind, VideoOrientation } from '../types/api.ts'
import { formatSavedAt } from './asset.ts'
import type { Localized } from './i18n.ts'

// 動画生成モデルが1回で作れる長さ（秒）。バックエンドの schemas/video.py と同じ値
export const MIN_SECONDS = 3
export const MAX_SECONDS = 15

// 動画に付けられる名前の長さ。バックエンドの schemas/video.py と同じ値
export const MAX_VIDEO_TITLE_LENGTH = 200

// 作った動画の種類の表示名
export const VIDEO_KIND_LABELS: Record<VideoKind, Localized> = {
  ai: { en: 'AI video', ja: 'AI動画' },
  ai_edit: { en: 'AI video (edited)', ja: 'AI動画（修正）' },
  layout: { en: 'Vertical video', ja: '縦型の動画' },
  movie: { en: 'Exported video', ja: '書き出した動画' },
  unknown: { en: 'Unknown type', ja: '種類不明' },
}

// 作った動画の名前。無ければ、保存した日時を名前の代わりにする
export function videoName(video: Pick<Video, 'title' | 'created_at'>): string {
  return video.title || formatSavedAt(video.created_at)
}

// 「AIで直す」を出すか。AIで作った動画だけに出す。
// 種類の分からない動画は、AIが1回で作れる長さまでなら、AIで作ったものかもしれないので出す（長い動画を有料のAIに送らない）
export function canEditWithAi(video: Pick<Video, 'kind' | 'duration_seconds'>): boolean {
  if (video.kind === 'ai' || video.kind === 'ai_edit') return true
  return video.kind === 'unknown' && video.duration_seconds <= MAX_SECONDS
}

// 画面で選べる動画の向き
export const ORIENTATIONS: { value: VideoOrientation; label: Localized; size: string; use: Localized }[] = [
  {
    value: 'vertical',
    label: { en: 'Vertical', ja: '縦型' },
    size: '9:16・1080×1920',
    use: { en: 'Reels, TikTok, YouTube Shorts', ja: 'リール、TikTok、YouTubeショート' },
  },
  {
    value: 'horizontal',
    label: { en: 'Horizontal', ja: '横型' },
    size: '16:9・1920×1080',
    use: { en: 'Regular YouTube videos, etc.', ja: '通常のYouTube動画など' },
  },
]

// 画面で選べるナレーターの声
export const NARRATOR_VOICES: { value: NarratorVoice; label: Localized }[] = [
  { value: 'female', label: { en: 'Female', ja: '女性' } },
  { value: 'male', label: { en: 'Male', ja: '男性' } },
]

// その長さ（秒）の動画を1回で作れるか
export function canGenerate(seconds: number): boolean {
  return seconds >= MIN_SECONDS && seconds <= MAX_SECONDS
}

// 再生時間を「1:05」「1:02:03」の形にする。長さが分からなければ空文字
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return ''
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
