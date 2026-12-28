import { type Ref, ref, watch } from 'vue'
import { NARRATION_VOICES } from '../modules/narration.ts'
import { VOICE_TONES, type VoiceTone } from '../modules/voice.ts'
import type { NarrationVoice } from '../types/api.ts'

// 字幕を読み上げる声と、その調子。次も同じにするよう、ブラウザーに残す
function remembered<T extends string>(key: string, choices: readonly T[], first: T): Ref<T> {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(key)
  } catch {
    // 読めなければ、はじめの値にする
  }
  const chosen = ref(choices.find((value) => value === saved) ?? first) as Ref<T>
  watch(chosen, (next) => {
    try {
      localStorage.setItem(key, next)
    } catch {
      // 残せなくても、選べる
    }
  })
  return chosen
}

const voice = remembered<NarrationVoice>('speech-voice', NARRATION_VOICES.map(({ value }) => value), 'kore')
const tone = remembered<VoiceTone>('speech-tone', VOICE_TONES, 'normal')

export function useSpeechVoice() {
  return { voice, tone }
}
