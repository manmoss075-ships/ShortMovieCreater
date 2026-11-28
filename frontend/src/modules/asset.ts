import type { Asset } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 1回の依頼に付けられる素材の数。バックエンドの schemas/asset.py と同じ値
export const MAX_ASSETS = 9

// ファイルを選ぶ画面で選べる種類。バックエンドの services/asset.py が受け付けるものと同じ
export const ACCEPT = 'image/jpeg,image/png,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.mp4,.mov,.webm'

// 動画を作るAIが参考にできる数。バックエンドの services/asset.py と同じ値
export const MAX_VIDEO_REFERENCE_IMAGES = 6

export function maxReferenceVideos(durationSeconds: number): number {
  return durationSeconds <= 10 ? 3 : 1
}

// その素材の組み合わせを、その長さの動画の参考にできないときの理由。できるなら null
export function videoReferenceProblem(assets: Asset[], durationSeconds: number): Localized | null {
  const images = assets.filter((asset) => asset.kind === 'image').length
  const videos = assets.length - images
  if (images > MAX_VIDEO_REFERENCE_IMAGES) {
    return {
      en: `Up to ${MAX_VIDEO_REFERENCE_IMAGES} images can be used as references for a video (currently ${images}).`,
      ja: `動画の参考にできる画像は${MAX_VIDEO_REFERENCE_IMAGES}枚までです（いま${images}枚）。`,
    }
  }
  const limit = maxReferenceVideos(durationSeconds)
  if (videos > limit) {
    return {
      en: `Up to ${limit} videos can be used as references for a ${durationSeconds}-second video (currently ${videos}).`,
      ja: `${durationSeconds}秒の動画を作るときに参考にできる動画は${limit}本までです（いま${videos}本）。`,
    }
  }
  return null
}

// 保存した日時を「11/28 14:05」の形にする（今年でなければ年も付ける）。読めなければ空文字
export function formatSavedAt(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
  const day = `${date.getMonth() + 1}/${date.getDate()}`
  return date.getFullYear() === now.getFullYear() ? `${day} ${time}` : `${date.getFullYear()}/${day} ${time}`
}
