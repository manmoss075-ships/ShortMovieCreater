// AIに頼む前に出す、料金の目安。値段はここだけに書く。
// 確かめた日: 2026-12-28
// 公式のページ: https://ai.google.dev/gemini-api/docs/pricing
// ここに無いモデルは、似た名前のものの値段を当てはめず、「料金がかかります」とだけ出す

import type { AiInfo } from '../types/api.ts'
import type { Localized } from './i18n.ts'

const CHECKED_ON = '2026-12-28'

// 動画の、できあがり1秒あたりの値段（ドル）。モデルと解像度ごと。
// ページに書かれた概算（通常の料金）で、依頼文や参考素材（入力）の分は含まない
const VIDEO_DOLLARS_PER_SECOND: Record<string, Record<string, number>> = {
  'gemini-omni-1.2-flash': { '360p': 0.023, '720p': 0.07, '1080p': 0.104, '4k': 0.209 },
}

// 読み上げの、100万トークンあたりの値段（ドル）。input は文字、output は音声。
// 音声1秒が何トークンかは書かれていないので、秒や金額の目安には直さない
const SPEECH_DOLLARS_PER_MILLION_TOKENS: Record<string, { input: number; output: number }> = {
  'gemini-2.5-flash-preview-tts': { input: 0.5, output: 10 },
}

const COSTS_MONEY: Localized = { en: 'This costs money.', ja: '料金がかかります。' }

// AIに渡すもの。text は依頼文だけ、references は参考素材も、video はもとの動画も渡す。
// どれも、作る動画の値段とは別に料金がかかる。いくらかかるかは確かめられないので、別にかかることだけを伝える
export type AiInput = 'text' | 'references' | 'video'
const INPUT_LABELS: Record<AiInput, Localized> = {
  text: { en: 'The request text is', ja: '依頼文' },
  references: { en: 'The request text and the references are', ja: '依頼文と参考素材' },
  video: { en: 'The request text and the original video are', ja: '依頼文と、もとの動画' },
}

function valueOf<T>(table: Record<string, T>, key: string): T | null {
  return Object.hasOwn(table, key) ? (table[key] ?? null) : null
}

// 頼む前に出す、料金の文。videoSeconds は、作る動画の長さ（動画でなければ使わない）
export function priceNote(info: Pick<AiInfo, 'model' | 'resolution'>, videoSeconds: number | null, input: AiInput = 'text'): Localized {
  const extra = INPUT_LABELS[input]
  const perSecond = valueOf(valueOf(VIDEO_DOLLARS_PER_SECOND, info.model) ?? {}, info.resolution ?? '')
  if (videoSeconds !== null && perSecond !== null) {
    const total = (perSecond * videoSeconds).toFixed(2)
    return {
      en: `This costs money: roughly $${total} (${videoSeconds}s × about $${perSecond} per second at ${info.resolution}, official price as of ${CHECKED_ON}). ${extra.en} charged separately.`,
      ja: `料金がかかります。目安は約${total}ドルです（${info.resolution}で1秒あたり約${perSecond}ドル×${videoSeconds}秒。${CHECKED_ON}に確かめた公式の値段）。${extra.ja}の分は別にかかります。`,
    }
  }
  const speech = valueOf(SPEECH_DOLLARS_PER_MILLION_TOKENS, info.model)
  if (videoSeconds === null && speech) {
    return {
      en: `This costs money: $${speech.input} per million tokens of text and $${speech.output} per million tokens of audio (official price as of ${CHECKED_ON}).`,
      ja: `料金がかかります。100万トークンあたり、文字が${speech.input}ドル、音声が${speech.output}ドルです（${CHECKED_ON}に確かめた公式の値段）。`,
    }
  }
  if (input === 'text') return COSTS_MONEY
  return { en: `${COSTS_MONEY.en} ${extra.en} charged too.`, ja: `${COSTS_MONEY.ja}${extra.ja}の分もかかります。` }
}
