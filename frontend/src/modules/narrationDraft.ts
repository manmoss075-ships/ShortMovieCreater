// Narration の書きかけ（入力と、手直し中の台本）を、ブラウザーに残す形。Vue も fetch も使わない

import type { NarrationLine, NarrationScript, NarrationVoice } from '../types/api.ts'
import { DEFAULT_NARRATION_SECONDS, MAX_NARRATION_LINES, MAX_NARRATION_SECONDS, NARRATION_VOICES } from './narration.ts'
import { choiceOr, isFileId, isRecord, numberOr, openDraft, parseList, type Saved, serializeDraft, textOf } from './savedDraft.ts'

// 項目を足すときは、ここと、下の emptyNarrationDraft()・parseNarrationDraft() と、useNarration の readDraft()・writeDraft() に足す
export type NarrationDraft = {
  theme: string
  durationSeconds: number
  instructions: string
  // もとにする台本（Scenario で保存したもの）のID
  scenarioId: string | null
  script: NarrationScript | null
  voice: NarrationVoice
}

// 長さの下限（秒）と、文字数の上限。バックエンドの NarrationScriptRequest と同じ値
const MIN_NARRATION_SECONDS = 3
const MAX_THEME_LENGTH = 500
const MAX_INSTRUCTIONS_LENGTH = 1000

// 最初の状態。何も入力していない
export function emptyNarrationDraft(): NarrationDraft {
  return { theme: '', durationSeconds: DEFAULT_NARRATION_SECONDS, instructions: '', scenarioId: null, script: null, voice: 'kore' }
}

export function serializeNarrationDraft(draft: NarrationDraft): string {
  return serializeDraft(draft)
}

// 読めなければ null。形や範囲のおかしい項目は、捨てるか既定に戻す
export function parseNarrationDraft(text: string): NarrationDraft | null {
  const saved = openDraft(text)
  if (!saved) return null
  const base = emptyNarrationDraft()
  return {
    theme: textOf(saved.theme, MAX_THEME_LENGTH),
    durationSeconds: numberOr(saved.durationSeconds, MIN_NARRATION_SECONDS, MAX_NARRATION_SECONDS, base.durationSeconds),
    instructions: textOf(saved.instructions, MAX_INSTRUCTIONS_LENGTH),
    scenarioId: isFileId(saved.scenarioId) ? saved.scenarioId : null,
    script: parseScript(saved.script),
    voice: choiceOr(saved.voice, NARRATION_VOICES.map((option) => option.value), base.voice),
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
