import type { Subtitle } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 1本の動画に付けられる時間指定の字幕の数。バックエンドの schemas/layout.py と同じ値
export const MAX_SUBTITLES = 100

// 字幕を足したときの、はじめの長さ（秒）
const DEFAULT_SUBTITLE_SECONDS = 3

// 秒数を0.1秒単位にそろえる
export function roundSeconds(seconds: number): number {
  return Math.round(seconds * 10) / 10
}

// 次の字幕のはじめの値。from を渡せばそこから、無ければ最後の字幕の終わりから始め、動画の長さで止める
export function nextSubtitle(subtitles: Subtitle[], duration: number | null, from?: number): Subtitle {
  const last = subtitles.reduce((end, s) => Math.max(end, s.end_seconds), 0)
  const limit = duration ?? Number.POSITIVE_INFINITY
  const start = roundSeconds(Math.min(from ?? last, Math.max(limit - 0.1, 0)))
  const end = roundSeconds(Math.min(start + DEFAULT_SUBTITLE_SECONDS, limit))
  return { start_seconds: start, end_seconds: end > start ? end : roundSeconds(start + 0.1), text: '' }
}

// 字幕の誤りを、送る前に見つける（バックエンドの検証と同じ順・日本語は同じ文面）。問題なければ null
export function subtitlesProblem(subtitles: Subtitle[], duration: number | null): Localized | null {
  for (const [index, s] of subtitles.entries()) {
    const number = index + 1
    if (!s.text.trim()) return { en: `Enter the text of subtitle ${number}.`, ja: `${number}行目の字幕の文字を入力してください。` }
    if (!Number.isFinite(s.start_seconds) || s.start_seconds < 0) {
      return { en: `Subtitle ${number} must start at 0 seconds or later.`, ja: `${number}行目の字幕の開始は0秒以上にしてください。` }
    }
    if (!(s.end_seconds > s.start_seconds)) {
      return { en: `Subtitle ${number} must end after it starts.`, ja: `${number}行目の字幕は、終了を開始より後にしてください。` }
    }
    // 動画の長さは小数で、入力は0.1秒刻みなので、少しだけ余裕を持たせる（バックエンドと同じ）
    if (duration !== null && s.end_seconds > duration + 0.1) {
      return {
        en: `Subtitle ${number} ends (${s.end_seconds}s) after the video ends (${duration.toFixed(1)}s).`,
        ja: `${number}行目の字幕の終了（${s.end_seconds}秒）が、動画の長さ（${duration.toFixed(1)}秒）を超えています。`,
      }
    }
  }
  const ordered = [...subtitles.entries()].sort((a, b) => a[1].start_seconds - b[1].start_seconds)
  for (let i = 1; i < ordered.length; i++) {
    const [indexA, a] = ordered[i - 1]
    const [indexB, b] = ordered[i]
    if (b.start_seconds < a.end_seconds) {
      const [first, second] = [indexA + 1, indexB + 1].sort((x, y) => x - y)
      return { en: `Subtitles ${first} and ${second} overlap.`, ja: `${first}行目と${second}行目の字幕の時間が重なっています。` }
    }
  }
  return null
}
