// Scenario の画面の詳細設定（任意）の項目。欄の名前と、欄に薄く出す例の文。文を直すときは、ここだけを書き換える

import type { ScriptDetails } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 詳細設定の項目。label は欄の名前、example は欄に薄く出す例
export type DetailField = { key: keyof ScriptDetails; label: Localized; example: Localized }

export const DETAIL_FIELDS: DetailField[] = [
  {
    key: 'characters',
    label: { en: 'Characters', ja: '登場人物' },
    example: { en: 'One female trainer in her 30s, in sportswear', ja: 'スポーツウェアの30代の女性トレーナー1人' },
  },
  {
    key: 'setting',
    label: { en: 'Setting', ja: '背景' },
    example: { en: 'A bright room with morning light', ja: '朝の光が入る明るい部屋' },
  },
  {
    key: 'tone',
    label: { en: 'Tone', ja: '口調' },
    example: { en: 'Casual and upbeat', ja: '明るく、くだけた口調' },
  },
  {
    key: 'visual_style',
    label: { en: 'Look of the video', ja: '映像の見た目' },
    example: { en: 'Live-action, soft natural light, slow camera moves', ja: '実写風、やわらかい自然光、ゆっくりしたカメラ' },
  },
  {
    key: 'opening',
    label: { en: 'Opening', ja: '始まり' },
    example: { en: 'Ask "Are your shoulders rock hard?" in the first 2 seconds', ja: '最初の2秒で「肩、ガチガチじゃない？」と問いかける' },
  },
  {
    key: 'ending',
    label: { en: 'Ending', ja: '終わり方' },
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
