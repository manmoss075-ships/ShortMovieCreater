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
        title: { en: 'Load the URL', ja: 'URLを読み込む' },
        text: {
          en: 'Click ShortMovieCreater at the top left to open Home, paste a YouTube URL and click "Load".',
          ja: '左上の「ShortMovieCreater」を押してホームを開き、YouTubeのURLを貼り付けて「読み込む」を押します。',
        },
        image: 'youtube-1.png',
      },
      {
        title: { en: 'Choose the range', ja: '使う範囲を決める' },
        text: {
          en: 'Set the range with "Set current position as start" / "Set current position as end", the time fields, or the ±0.1s buttons (up to 90 seconds).',
          ja: '「今の位置を開始に」「今の位置を終了に」や、時刻の入力・±0.1秒のボタンで範囲を決めます（90秒まで）。',
        },
        image: 'youtube-2.png',
      },
      {
        title: { en: 'Import', ja: '取り込む' },
        text: {
          en: 'Click "Import this range" to go to the Jobs screen.',
          ja: '「この範囲を取り込む」を押すと、「Jobs」の画面に移ります。',
        },
        image: 'youtube-3.png',
      },
      {
        title: { en: 'Start the vertical video', ja: '縦型の編集を始める' },
        text: {
          en: 'When the import finishes, click "Make a vertical video".',
          ja: '取り込みが終わったら「縦型動画を作る」を押します。',
        },
        image: 'youtube-4.png',
      },
      {
        title: { en: 'Add text and make the video', ja: '文字を入れて作る' },
        text: {
          en: 'Enter the title, subtitles and any audio while checking the preview on the right, then click "Create vertical video" at the bottom.',
          ja: '右のプレビューを見ながらタイトル・字幕・重ねる音声を入れ、画面の下の「縦型動画を作成」を押します。',
        },
        image: 'youtube-5.png',
      },
      {
        title: { en: 'Get the finished video', ja: 'できた動画を受け取る' },
        text: {
          en: 'When it is done, click "Download" (you can also find the video later in Videos at the top).',
          ja: 'できあがったら「ダウンロード」を押します（あとからでも、上の「Videos」で開けます）。',
        },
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
        text: {
          en: 'Choose Scenario under Movie at the top.',
          ja: '上の「Movie」から「Scenario」を選びます。',
        },
        image: 'ai-1.png',
      },
      {
        title: { en: 'Write the script', ja: '台本を作る' },
        text: {
          en: 'Enter a theme, choose the orientation, then click "Write script".',
          ja: 'テーマを入れて動画の向きを選び、「台本を作成」を押します。',
        },
        image: 'ai-2.png',
      },
      {
        title: { en: 'Edit and save the script', ja: '台本を直して保存する' },
        text: {
          en: 'Rewrite any parts you want to change, then click "Save".',
          ja: '直したいところを書き換えて「保存」を押します。',
        },
        image: 'ai-3.png',
      },
      {
        title: { en: 'Make the video', ja: '動画を作る' },
        text: {
          en: 'Open AI Video under Movie, choose the saved script and the voice, then click "Make video".',
          ja: '「Movie」の「AI Video」で保存した台本を選び、声を決めて「動画を作成」を押します。',
        },
        image: 'ai-4.png',
      },
      {
        title: { en: 'Get the finished video', ja: 'できた動画を受け取る' },
        text: {
          en: 'When it is done, open the video from Videos at the top and click "Download".',
          ja: 'できあがったら、上の「Videos」で動画を開いて「ダウンロード」を押します。',
        },
        image: 'ai-5.png',
      },
    ],
  },
]
