import type { NarrationVoice } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// ナレーション全体の長さと行の数の上限。バックエンドの schemas/narration.py と同じ値
export const MAX_NARRATION_SECONDS = 180
export const MAX_NARRATION_LINES = 40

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
