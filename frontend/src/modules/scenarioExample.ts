// Scenario の画面の「書き方の例」に出す文。テーマと追加の指示に、どんな内容を書くとよいかを箇条書きで見せ、
// そのまま入力欄に入れられる入力例を1つ持つ。文を直すときは、ここだけを書き換える

import type { Localized } from './i18n.ts'

// 書くとよい項目の1つ。what は何を書くか、example はその例
export type WritingPoint = { what: Localized; example: Localized }

export type WritingSection = { field: Localized; points: WritingPoint[] }

export const WRITING_SECTIONS: WritingSection[] = [
  {
    field: { en: 'Theme', ja: 'テーマ' },
    points: [
      {
        what: { en: 'What the video is about', ja: '何についての動画か（題材）' },
        example: { en: 'A 5-minute morning stretch for stiff shoulders', ja: '朝5分でできる肩こり解消ストレッチ' },
      },
      {
        what: { en: 'Who it is for', ja: '誰に向けた動画か（見る人）' },
        example: { en: 'People in their 20s and 30s who sit at a desk all day', ja: 'デスクワークで肩がこっている20〜30代' },
      },
      {
        what: { en: 'What viewers should do or feel afterwards', ja: '見た人にどうなってほしいか（ゴール）' },
        example: { en: 'Try the moves right away', ja: 'その場で真似して、体をほぐしてもらう' },
      },
    ],
  },
  {
    field: { en: 'Additional instructions', ja: '追加の指示' },
    points: [
      {
        what: { en: 'Tone and mood', ja: '口調・雰囲気' },
        example: { en: 'Casual and upbeat', ja: '明るく、くだけた口調で' },
      },
      {
        what: { en: 'Look of the video', ja: '映像の見た目' },
        example: { en: 'Live-action, a bright room with natural light', ja: '実写風。自然光の入る明るい部屋' },
      },
      {
        what: { en: 'Who appears', ja: '登場する人' },
        example: { en: 'One female trainer in her 30s, in sportswear', ja: 'スポーツウェアの30代の女性トレーナー1人' },
      },
      {
        what: { en: 'How it opens and ends', ja: '始まりと終わり方' },
        example: {
          en: 'Open with a question in the first 2 seconds; end by asking viewers to save the video',
          ja: '最初の2秒で問いかけてつかみ、最後は「保存して明日もやろう」で締める',
        },
      },
      {
        what: { en: 'Things to avoid', ja: '入れてほしくないこと' },
        example: { en: 'No technical jargon', ja: '難しい専門用語は使わない' },
      },
    ],
  },
]

// そのまま入力欄に入れられる入力例
export const SAMPLE_INPUT: { theme: Localized; seconds: number; instructions: Localized } = {
  theme: {
    en: 'A 5-minute morning stretch for stiff shoulders. Show three easy moves for people in their 20s and 30s who sit at a desk all day, so they try them right away.',
    ja: '朝5分でできる肩こり解消ストレッチ。デスクワークで肩がこっている20〜30代に向けて、真似しやすい3つの動きを紹介し、その場でやってもらう。',
  },
  seconds: 15,
  instructions: {
    en: 'Casual and upbeat. Live-action look in a bright room with natural light, with one female trainer in her 30s in sportswear demonstrating. Open with "Are your shoulders rock hard?" in the first 2 seconds, and end with "Save this and do it again tomorrow". No technical jargon.',
    ja: '明るく、くだけた口調で。実写風で、自然光の入る明るい部屋で、スポーツウェアの30代の女性トレーナー1人が実演する。最初の2秒で「肩、ガチガチじゃない？」と問いかけてつかみ、最後は「保存して明日もやろう」で締める。難しい専門用語は使わない。',
  },
}
