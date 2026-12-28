import type { Asset, AssetKind } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 1回の依頼に付けられる素材の数。バックエンドの schemas/asset.py と同じ値
export const MAX_ASSETS = 9
// 素材に付けられる名前の長さ。バックエンドの schemas/asset.py と同じ値
export const MAX_ASSET_TITLE_LENGTH = 200

// ファイルを選ぶ画面で選べる種類（画像・動画）。バックエンドの services/asset.py が受け付けるものと同じ
export const ACCEPT = 'image/jpeg,image/png,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.mp4,.mov,.webm'
// 音声を選ぶときに選べる種類。バックエンドの services/asset.py が受け付けるものと同じ
export const ACCEPT_AUDIO = 'audio/mpeg,audio/wav,audio/mp4,audio/aac,audio/ogg,.mp3,.wav,.m4a,.aac,.ogg'

// 素材の種類の呼び名
export const ASSET_KIND_LABELS: Record<AssetKind, Localized> = {
  image: { en: 'Image', ja: '画像' },
  video: { en: 'Video', ja: '動画' },
  audio: { en: 'Audio', ja: '音声' },
}

// 一覧で見分けるための素材の名前。付けた名前（もとの動画のタイトル）、アップロードしたファイル名、種類の呼び名の順に使う
export function assetName(asset: Asset): Localized {
  const name = asset.title || asset.filename
  return name ? { en: name, ja: name } : ASSET_KIND_LABELS[asset.kind]
}

// 一覧の種類の切り替えに並べる順
const KIND_ORDER: AssetKind[] = ['video', 'image', 'audio']

// 一覧にある素材の種類。切り替えに並べる順で返す
export function assetKindsIn(assets: Asset[]): AssetKind[] {
  return KIND_ORDER.filter((kind) => assets.some((asset) => asset.kind === kind))
}

// 名前を比べるときの形。全角と半角、大文字と小文字、前後の空白の違いを無くす
export function searchKey(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim()
}

// 種類（null ならすべて）と名前の一部で、一覧を絞る。nameOf は、画面に出している名前を返す
export function filterAssets(assets: Asset[], kind: AssetKind | null, query: string, nameOf: (asset: Asset) => string): Asset[] {
  const key = searchKey(query)
  return assets.filter((asset) => (kind === null || asset.kind === kind) && searchKey(nameOf(asset)).includes(key))
}

// 動画を作るAIが参考にできる数。バックエンドの services/asset.py と同じ値
export const MAX_VIDEO_REFERENCE_IMAGES = 6

export function maxReferenceVideos(durationSeconds: number): number {
  return durationSeconds <= 10 ? 3 : 1
}

// その素材の組み合わせを、その長さの動画の参考にできないときの理由。できるなら null
export function videoReferenceProblem(assets: Asset[], durationSeconds: number): Localized | null {
  const images = assets.filter((asset) => asset.kind === 'image').length
  const videos = assets.filter((asset) => asset.kind === 'video').length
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
