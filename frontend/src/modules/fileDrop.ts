// 画面に落としたファイルの見分け方。Vue も DOM も使わない

import type { AssetKind } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 使えるファイルの拡張子と種類。バックエンドの services/asset.py の _TYPES・_EXTENSIONS と同じ
const EXTENSION_KINDS: Record<string, AssetKind> = {
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  mp4: 'video',
  mov: 'video',
  webm: 'video',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  aac: 'audio',
  ogg: 'audio',
}
const MIME_KINDS: Record<string, AssetKind> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'video/webm': 'video',
  'audio/mpeg': 'audio',
  'audio/mp3': 'audio',
  'audio/wav': 'audio',
  'audio/x-wav': 'audio',
  'audio/wave': 'audio',
  'audio/mp4': 'audio',
  'audio/x-m4a': 'audio',
  'audio/aac': 'audio',
  'audio/ogg': 'audio',
}

export type DroppedFile = { name: string; type: string }

// 素材としての種類。使えないファイルなら null。
// バックエンドと同じく、拡張子で決め、知らない拡張子のときだけブラウザーの伝える種類（MIME）を見る。中身はバックエンドが確かめる
export function fileKind({ name, type }: DroppedFile): AssetKind | null {
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  const mime = type.split(';')[0]?.trim().toLowerCase() ?? ''
  if (Object.hasOwn(EXTENSION_KINDS, extension)) return EXTENSION_KINDS[extension] ?? null
  return Object.hasOwn(MIME_KINDS, mime) ? (MIME_KINDS[mime] ?? null) : null
}

// 名前の終わりの、使えるファイルの拡張子を除く。「Vol.2」のような、拡張子ではない点は残す
export function withoutExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 && Object.hasOwn(EXTENSION_KINDS, name.slice(dot + 1).toLowerCase()) ? name.slice(0, dot).trimEnd() : name
}

// 使えるものと使えないものに分ける。どちらも、もとの順のまま
export function sortFiles<T extends DroppedFile>(files: readonly T[]): { usable: T[]; unusable: T[] } {
  return { usable: files.filter((file) => fileKind(file) !== null), unusable: files.filter((file) => fileKind(file) === null) }
}

// 音のファイルを後ろに回す。音楽は動画の長さに合わせて繰り返すので、映像を先に足す
export function audioLast<T extends DroppedFile>(files: readonly T[]): T[] {
  return [...files.filter((file) => fileKind(file) !== 'audio'), ...files.filter((file) => fileKind(file) === 'audio')]
}

// 使えないファイルの名前と理由
export function unusableMessage(files: readonly DroppedFile[]): Localized {
  return {
    en: `Cannot use: ${files.map((file) => file.name).join(', ')}\nYou can use images (JPEG, PNG), videos (MP4, MOV, WebM) and audio (MP3, WAV, M4A, AAC, OGG).`,
    ja: `使えないファイルです: ${files.map((file) => file.name).join('、')}\n使えるのは、画像（JPEG・PNG）・動画（MP4・MOV・WebM）・音声（MP3・WAV・M4A・AAC・OGG）です。`,
  }
}
