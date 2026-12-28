// 設定のページの「使い方」のタブに出す、作品を1本作る手順。上から順に番号を振って出す。
// 画像は frontend/public/guide/ に置き、image にファイル名を書く（画面の写真。使うところは赤い枠で囲む）
// 文言は英語と日本語を並べて書き、画像は両方の言語で同じものを使う

import type { Localized } from './i18n.ts'

export type GuideStep = {
  // 見出し（何をするか）
  title: Localized
  // 簡潔な一文
  text: Localized
  // frontend/public/guide/ の中のファイル名
  image: string
}

export const GUIDE_TITLE: Localized = { en: 'Make one video', ja: '動画を1本作る' }
export const GUIDE_LEAD: Localized = {
  en: 'This is free. Only the parts that ask the AI cost money, and you see the cost before you ask.',
  ja: 'この手順では、料金はかかりません。料金がかかるのはAIに頼むときだけで、頼む前に知らせます。',
}

export const GUIDE_STEPS: GuideStep[] = [
  {
    title: { en: 'Drop your videos and photos', ja: '動画や写真を置く' },
    text: {
      en: 'Open Projects at the top and drop your videos and photos to make a new project.',
      ja: '上の「作品」を開いて動画や写真を置くと、新しい作品ができます。',
    },
    image: 'project-1.png',
  },
  {
    title: { en: 'Arrange the scenes', ja: '場面を並べる' },
    text: {
      en: 'Drag the scenes on the left to reorder them, and click one to set its length on the right.',
      ja: '左の場面を掴んで並べ替え、押すと右で長さを変えられます。',
    },
    image: 'project-2.png',
  },
  {
    title: { en: 'Write subtitles', ja: '字幕を書く' },
    text: {
      en: 'Click "Write a subtitle…" under a scene, type, and press Enter to go on to the next one.',
      ja: '場面の「字幕を書く…」を押して書き、Enter で次の字幕に進みます。',
    },
    image: 'project-3.png',
  },
  {
    title: { en: 'Add a title', ja: 'タイトルを入れる' },
    text: {
      en: 'Click "＋ Title" to show words from start to finish, and drag them in the preview to move them.',
      ja: '「＋ タイトル」で始めから終わりまで出す文字を入れ、プレビューで掴んで動かします。',
    },
    image: 'project-4.png',
  },
  {
    title: { en: 'Add music', ja: '音楽を足す' },
    text: {
      en: 'Click "＋ Music" and choose an audio file, or a beat you made.',
      ja: '「＋ 音楽」を押して、音声のファイルか、自分で作ったビートを選びます。',
    },
    image: 'project-5.png',
  },
  {
    title: { en: 'Export and save', ja: '書き出して保存する' },
    text: {
      en: 'Click "Export" at the top right, and click "Save" when the video is ready.',
      ja: '右上の「書き出す」を押し、できあがったら「保存」を押します。',
    },
    image: 'project-6.png',
  },
]
