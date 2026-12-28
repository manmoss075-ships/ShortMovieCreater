import { ref, watch } from 'vue'
import { NARRATION_VOICES } from '../modules/narration.ts'
import type { NarrationVoice } from '../types/api.ts'

// 字幕を読み上げる声。次も同じ声にするよう、ブラウザーに残す
const KEY = 'speech-voice'

function readVoice(): NarrationVoice {
  try {
    const saved = localStorage.getItem(KEY)
    return NARRATION_VOICES.find(({ value }) => value === saved)?.value ?? 'kore'
  } catch {
    return 'kore'
  }
}

const voice = ref<NarrationVoice>(readVoice())
watch(voice, (next) => {
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // 残せなくても、選べる
  }
})

export function useSpeechVoice() {
  return { voice }
}
