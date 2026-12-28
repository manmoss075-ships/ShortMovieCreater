// 前の「読み上げ」の画面が、ブラウザーに残していた書きかけ（入力と、手直し中の文）の形。作品に移すとき（movedDraft.ts）だけに読む。Vue も fetch も使わない

import type { NarrationLine, NarrationScript, NarrationVoice } from '../types/api.ts'
import { MAX_NARRATION_LINES, MAX_NARRATION_SECONDS, NARRATION_VOICES } from './narration.ts'
import { choiceOr, isRecord, numberOr, openDraft, parseList, type Saved, textOf } from './savedDraft.ts'

export type NarrationDraft = {
  theme: string
  instructions: string
  script: NarrationScript | null
  voice: NarrationVoice
}

const MAX_THEME_LENGTH = 500
const MAX_INSTRUCTIONS_LENGTH = 1000

// 読めなければ null。形や範囲のおかしい項目は、捨てるか既定に戻す
export function parseNarrationDraft(text: string): NarrationDraft | null {
  const saved = openDraft(text)
  if (!saved) return null
  return {
    theme: textOf(saved.theme, MAX_THEME_LENGTH),
    instructions: textOf(saved.instructions, MAX_INSTRUCTIONS_LENGTH),
    script: parseScript(saved.script),
    voice: choiceOr(saved.voice, NARRATION_VOICES.map((option) => option.value), 'kore'),
  }
}

function parseScript(value: unknown): NarrationScript | null {
  if (!isRecord(value)) return null
  return {
    title: textOf(value.title),
    voice_style: textOf(value.voice_style),
    lines: parseList(value.lines, parseLine).slice(0, MAX_NARRATION_LINES),
  }
}

// 文章の読めない行は捨てる。時刻だけがおかしければ、頭（0秒）に置く
function parseLine(value: Saved): NarrationLine | null {
  if (typeof value.text !== 'string') return null
  return { start_seconds: numberOr(value.start_seconds, 0, MAX_NARRATION_SECONDS, 0), text: value.text, delivery: textOf(value.delivery) }
}
