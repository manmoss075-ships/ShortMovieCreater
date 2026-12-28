import type { NarrationLine, NarrationScript, NarrationVoice } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// ナレーション全体の長さと行の数の上限。バックエンドの schemas/narration.py と同じ値
export const MAX_NARRATION_SECONDS = 180
export const MAX_NARRATION_LINES = 40
// 新しく作るときの長さの初期値（秒）。AI動画の上限に合わせる
export const DEFAULT_NARRATION_SECONDS = 15
// 行を足すとき、前の行の何秒後に置くか
const NEW_LINE_GAP_SECONDS = 2

// 画面で選べる声。Gemini の音声合成の声
export const NARRATION_VOICES: { value: NarrationVoice; label: Localized }[] = [
  { value: 'kore', label: { en: 'Kore (female, calm)', ja: 'Kore（女性・落ち着いた）' } },
  { value: 'aoede', label: { en: 'Aoede (female, light)', ja: 'Aoede（女性・軽やか）' } },
  { value: 'leda', label: { en: 'Leda (female, youthful)', ja: 'Leda（女性・若々しい）' } },
  { value: 'zephyr', label: { en: 'Zephyr (female, bright)', ja: 'Zephyr（女性・明るい）' } },
  { value: 'charon', label: { en: 'Charon (male, storyteller)', ja: 'Charon（男性・語りかける）' } },
  { value: 'orus', label: { en: 'Orus (male, calm)', ja: 'Orus（男性・落ち着いた）' } },
  { value: 'puck', label: { en: 'Puck (male, upbeat)', ja: 'Puck（男性・元気）' } },
  { value: 'fenrir', label: { en: 'Fenrir (male, passionate)', ja: 'Fenrir（男性・熱っぽい）' } },
]

// index 番目の行の後ろに足す、空の行
export function lineAfter(lines: NarrationLine[], index: number): NarrationLine {
  const previous = lines[index]
  const start = previous ? Math.min(previous.start_seconds + NEW_LINE_GAP_SECONDS, MAX_NARRATION_SECONDS) : 0
  return { start_seconds: start, text: '', delivery: '' }
}

// 読み上げる順（読み始める時刻の早い順）に並べた行
export function sortedLines(lines: NarrationLine[]): NarrationLine[] {
  return [...lines].sort((a, b) => a.start_seconds - b.start_seconds)
}

// 手で直したナレーションの台本を、音声にできない理由。できるなら null
export function narrationProblem(script: NarrationScript): Localized | null {
  if (script.lines.length === 0) return { en: 'Add at least one line.', ja: '行を1つ以上入れてください。' }
  if (script.lines.length > MAX_NARRATION_LINES) {
    return { en: `Use up to ${MAX_NARRATION_LINES} lines.`, ja: `行は${MAX_NARRATION_LINES}行までにしてください。` }
  }
  const empty = script.lines.findIndex((line) => !line.text.trim())
  if (empty >= 0) return { en: `Line ${empty + 1} has no text.`, ja: `${empty + 1}行目の文章が空です。` }
  const outside = script.lines.findIndex(
    (line) => !Number.isFinite(line.start_seconds) || line.start_seconds < 0 || line.start_seconds > MAX_NARRATION_SECONDS,
  )
  if (outside >= 0) {
    return {
      en: `The start of line ${outside + 1} must be between 0 and ${MAX_NARRATION_SECONDS} seconds.`,
      ja: `${outside + 1}行目の開始は、0〜${MAX_NARRATION_SECONDS}秒にしてください。`,
    }
  }
  return null
}
