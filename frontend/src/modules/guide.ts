// 設定のページの「使い方」のタブに出す手順。上から順に番号を振って出す。
// 画像は frontend/public/guide/ に置き、image にファイル名を書く（画面の写真。押すところは赤い枠で囲む）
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

export type GuideSection = {
  id: string
  title: Localized
  // この流れの前置き（一文）
  lead: Localized
  steps: GuideStep[]
}

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'youtube',
    title: { en: 'Make a vertical video from a YouTube video', ja: 'YouTubeの動画から縦型動画を作る' },
    lead: { en: 'No AI is used, so it is free.', ja: 'AIを使わないので、料金はかかりません。' },
    steps: [
      {
        title: { en: 'Open Import', ja: '「Import」を開く' },
        text: { en: 'Choose Import under Movie at the top to show the URL field.', ja: '上の「Movie」から「Import」を選ぶと、URLを入れる欄が出ます。' },
        image: 'youtube-1.png',
      },
      {
        title: { en: 'Load the URL', ja: 'URLを読み込む' },
        text: { en: 'Paste a YouTube URL and click Load.', ja: 'YouTubeのURLを貼り付けて「読み込む」を押します。' },
        image: 'youtube-2.png',
      },
      {
        title: { en: 'Choose the range', ja: '使う範囲を決める' },
        text: { en: 'Set the range with "Set start here" / "Set end here", the time fields, or the ±0.1 s buttons (up to 90 seconds).', ja: '「今の位置を開始に」「今の位置を終了に」や、時刻の入力・±0.1秒のボタンで範囲を決めます（90秒まで）。' },
        image: 'youtube-3.png',
      },
      {
        title: { en: 'Import', ja: '取り込む' },
        text: { en: 'Click "Import this range" to go to the Jobs screen.', ja: '「この範囲を取り込む」を押すと、「Jobs」の画面に移ります。' },
        image: 'youtube-4.png',
      },
      {
        title: { en: 'Add text', ja: '文字を入れる' },
        text: {
          en: 'Click "Make vertical video", then enter the title, subtitles and any beat or audio while checking the result in the preview on the right.',
          ja: '「縦型動画を作る」を押し、タイトル・字幕・重ねるビートや音声を入れながら、右のプレビューで仕上がりを確かめます。',
        },
        image: 'youtube-5.png',
      },
      {
        title: { en: 'Make the vertical video', ja: '縦型動画を作る' },
        text: { en: 'Click "Create vertical video" at the bottom, then download the finished video.', ja: '画面の下の「縦型動画を作成」を押し、できた動画を「ダウンロード」します。' },
        image: 'youtube-6.png',
      },
    ],
  },
  {
    id: 'ai',
    title: { en: 'Make a video with AI', ja: 'AIで動画を作る' },
    lead: { en: 'This uses AI, so it costs money.', ja: 'AIを使うので、料金がかかります。' },
    steps: [
      {
        title: { en: 'Open Scenario', ja: '「Scenario」を開く' },
        text: { en: 'Choose Scenario under Movie at the top.', ja: '上の「Movie」から「Scenario」を選びます。' },
        image: 'ai-1.png',
      },
      {
        title: { en: 'Write the script', ja: '台本を作る' },
        text: { en: 'Enter a theme and length, then click "Create script".', ja: 'テーマと長さを入れて「台本を作成」を押します。' },
        image: 'ai-2.png',
      },
      {
        title: { en: 'Edit and save the script', ja: '台本を直して保存する' },
        text: { en: 'Rewrite any parts you want to change, then click "Save".', ja: '直したいところを書き換えて「保存」を押します。' },
        image: 'ai-3.png',
      },
      {
        title: { en: 'Make the video', ja: '動画を作る' },
        text: {
          en: 'In AI Video under Movie, choose the saved script and the orientation and voice, then click "Make video".',
          ja: '「Movie」の「AI Video」で保存した台本と向き・声を選び、「動画を作成」を押します。',
        },
        image: 'ai-4.png',
      },
      {
        title: { en: 'Get the finished video', ja: 'できた動画を受け取る' },
        text: { en: 'Open the finished video from Jobs at the top and click Download.', ja: '上の「Jobs」で完成した動画を開き、「ダウンロード」を押します。' },
        image: 'ai-5.png',
      },
    ],
  },
  {
    id: 'concat',
    title: { en: 'Make a video from videos, images and audio', ja: '動画・画像・音声から1本の動画を作る' },
    lead: { en: 'No AI is used, so it is free.', ja: 'AIを使わないので、料金はかかりません。' },
    steps: [
      {
        title: { en: 'Open Merge', ja: '「Merge」を開く' },
        text: { en: 'Choose Merge under Movie at the top.', ja: '上の「Movie」から「Merge」を選びます。' },
        image: 'concat-1.png',
      },
      {
        title: { en: 'Arrange the videos and images', ja: '動画・画像を並べる' },
        text: {
          en: 'Add finished videos or uploaded images and videos, and set the order with ↑↓.',
          ja: 'できあがった動画や、アップロードした画像・動画を追加し、↑↓で順番を決めます。',
        },
        image: 'concat-2.png',
      },
      {
        title: { en: 'Make the video', ja: '動画を作る' },
        text: {
          en: 'Add audio and choose a transition if you like, then click Make video.',
          ja: '必要なら音声と、つなぎ目の効果を選んで「動画を作る」を押します。',
        },
        image: 'concat-3.png',
      },
    ],
  },
]
