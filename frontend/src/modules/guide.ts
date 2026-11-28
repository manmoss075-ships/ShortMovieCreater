// 設定のページの「使い方」のタブに出す手順。上から順に番号を振って出す。
// 画像は frontend/public/guide/ に置き、image にファイル名を書く（画面の写真。押すところは赤い枠で囲む）

export type GuideStep = {
  // 見出し（何をするか）
  title: string
  // 簡潔な一文
  text: string
  // frontend/public/guide/ の中のファイル名
  image: string
}

export type GuideSection = {
  id: string
  title: string
  // この流れの前置き（一文）
  lead: string
  steps: GuideStep[]
}

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'youtube',
    title: 'YouTubeの動画から縦型動画を作る',
    lead: 'AIを使わないので、料金はかかりません。',
    steps: [
      {
        title: '「Import」を開く',
        text: '上の「Clips」から「Import」を選ぶと、URLを入れる欄が出ます。',
        image: 'youtube-1.png',
      },
      {
        title: 'URLを読み込む',
        text: 'YouTubeのURLを貼り付けて「読み込む」を押します。',
        image: 'youtube-2.png',
      },
      {
        title: '使う範囲を決める',
        text: '「今の位置を開始に」「今の位置を終了に」や、時刻の入力・±0.1秒のボタンで範囲を決めます（90秒まで）。',
        image: 'youtube-3.png',
      },
      {
        title: '取り込む',
        text: '「この範囲を取り込む」を押すと、「Jobs」の画面に移ります。',
        image: 'youtube-4.png',
      },
      {
        title: '文字を入れる',
        text: '「縦型動画を作る」を押し、タイトルと字幕を入れながら、右のプレビューで仕上がりを確かめます。',
        image: 'youtube-5.png',
      },
      {
        title: '縦型動画を作る',
        text: '画面の下の「縦型動画を作成」を押し、できた動画を「ダウンロード」します。',
        image: 'youtube-6.png',
      },
    ],
  },
  {
    id: 'ai',
    title: 'AIで動画を作る',
    lead: 'AIを使うので、料金がかかります。',
    steps: [
      {
        title: '「AIで動画を作る」を開く',
        text: '上の「Shorts」から「AI Video」を選びます。',
        image: 'ai-1.png',
      },
      {
        title: '台本を作る',
        text: 'テーマと長さを入れて「台本を作成」を押します。',
        image: 'ai-2.png',
      },
      {
        title: '台本を直す',
        text: 'できた台本を読み、直したいところを書き換えます。',
        image: 'ai-3.png',
      },
      {
        title: '動画を作る',
        text: '向きと声を選んで「動画を作成」を押します。',
        image: 'ai-4.png',
      },
      {
        title: 'できた動画を受け取る',
        text: '上の「Jobs」で完成した動画を開き、「ダウンロード」を押します。',
        image: 'ai-5.png',
      },
    ],
  },
  {
    id: 'concat',
    title: '動画をつなげて1本にする',
    lead: 'AIを使わないので、料金はかかりません。',
    steps: [
      {
        title: '「Merge」を開く',
        text: '上の「Clips」から「Merge」を選びます。',
        image: 'concat-1.png',
      },
      {
        title: '動画を並べる',
        text: '「追加」で動画を選び、↑↓で順番を決めます。',
        image: 'concat-2.png',
      },
      {
        title: 'つなげる',
        text: 'つなぎ目の効果を選んで「つなげる」を押すと、1本の動画ができます。',
        image: 'concat-3.png',
      },
    ],
  },
]
