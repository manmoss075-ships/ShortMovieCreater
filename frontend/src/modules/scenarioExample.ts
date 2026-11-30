// Scenario の画面の、詳細設定の項目と「書き方の例」に出す文。テーマと詳細設定に、どんな内容を書くとよいかを箇条書きで見せ、
// そのまま入力欄に入れられる入力例を1つ持つ。文を直すときは、ここだけを書き換える

import type { ScriptDetails } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 書くとよい項目の1つ。what は何を書くか、example はその例
export type WritingPoint = { what: Localized; example: Localized }

// テーマに書くとよいこと
export const THEME_POINTS: WritingPoint[] = [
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
]

// 詳細設定の項目。label は欄の名前、what は何を書くか、example はその例（欄の薄い例の文字にも使う）
export type DetailField = { key: keyof ScriptDetails; label: Localized; what: Localized; example: Localized }

export const DETAIL_FIELDS: DetailField[] = [
  {
    key: 'characters',
    label: { en: 'Characters', ja: '登場人物' },
    what: { en: 'Who appears, and what they look like', ja: '誰が出てくるか、どんな見た目か' },
    example: { en: 'One female trainer in her 30s, in sportswear', ja: 'スポーツウェアの30代の女性トレーナー1人' },
  },
  {
    key: 'setting',
    label: { en: 'Setting', ja: '背景' },
    what: { en: 'Where and when it takes place', ja: 'どこで・いつの場面か' },
    example: { en: 'A bright room with morning light', ja: '朝の光が入る明るい部屋' },
  },
  {
    key: 'tone',
    label: { en: 'Tone', ja: '口調' },
    what: { en: 'How the narration sounds', ja: '読み上げ・字幕の話し方' },
    example: { en: 'Casual and upbeat', ja: '明るく、くだけた口調' },
  },
  {
    key: 'visual_style',
    label: { en: 'Look of the video', ja: '映像の見た目' },
    what: { en: 'Style, colors and camera', ja: '画風・色合い・カメラの動き' },
    example: { en: 'Live-action, soft natural light, slow camera moves', ja: '実写風、やわらかい自然光、ゆっくりしたカメラ' },
  },
  {
    key: 'opening',
    label: { en: 'Opening', ja: '始まり' },
    what: { en: 'How the first seconds grab attention', ja: '最初の数秒で、どうつかむか' },
    example: { en: 'Ask "Are your shoulders rock hard?" in the first 2 seconds', ja: '最初の2秒で「肩、ガチガチじゃない？」と問いかける' },
  },
  {
    key: 'ending',
    label: { en: 'Ending', ja: '終わり方' },
    what: { en: 'How it wraps up, and what to ask viewers', ja: 'どう締めるか、見た人に何を促すか' },
    example: { en: 'End with "Save this and do it again tomorrow"', ja: '「保存して明日もやろう」で締める' },
  },
]

export function emptyDetails(): ScriptDetails {
  return { characters: '', setting: '', tone: '', visual_style: '', opening: '', ending: '' }
}

// 詳細設定に何か書いてあるか
export function hasDetails(details: ScriptDetails): boolean {
  return Object.values(details).some((value) => value.trim() !== '')
}

// そのまま入力欄に入れられる入力例。詳細設定は、各項目の例をそのまま使う
export const SAMPLE_INPUT: { theme: Localized; seconds: number; instructions: Localized } = {
  theme: {
    en: 'A 5-minute morning stretch for stiff shoulders. Show three easy moves for people in their 20s and 30s who sit at a desk all day, so they try them right away.',
    ja: '朝5分でできる肩こり解消ストレッチ。デスクワークで肩がこっている20〜30代に向けて、真似しやすい3つの動きを紹介し、その場でやってもらう。',
  },
  seconds: 15,
  instructions: { en: 'No technical jargon.', ja: '難しい専門用語は使わない。' },
}
