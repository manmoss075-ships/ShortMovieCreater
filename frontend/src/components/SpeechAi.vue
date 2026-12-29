<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useProjectAi } from '../composables/useProjectAi.ts'
import { useProjectAiState } from '../composables/useProjectAiState.ts'
import { useSpeechVoice } from '../composables/useSpeechVoice.ts'
import type { SubtitleClip } from '../modules/movie.ts'
import { NARRATION_VOICES } from '../modules/narration.ts'
import { speechProblem, VOICE_TONE_LABELS, VOICE_TONES, voiceDiffers, voiceOf, voiceOverrun } from '../modules/voice.ts'
import AiAction from './AiAction.vue'
import AiWaiting from './AiWaiting.vue'

// 字幕（時間の順）を、AIの声で読み上げてもらう欄。1つでも、いくつでも、1本の音声にする
const props = defineProps<{ targets: SubtitleClip[] }>()

const { title, audioClips, extendSubtitles } = useMovieEditor()
const { askVoice } = useProjectAi()
const { voiceWait } = useProjectAiState()
const { voice, tone } = useSpeechVoice()
const { t } = useLocale()

const wait = computed(() => voiceWait(props.targets.map((clip) => clip.key)))
const problem = computed(() => speechProblem(props.targets))
const spoken = computed(() => props.targets.filter((clip) => voiceOf(clip.spoken, audioClips.value) !== null))
const differs = computed(() => props.targets.some((clip) => voiceDiffers(clip, audioClips.value)))
const long = computed(() => props.targets.filter((clip) => voiceOverrun(clip, audioClips.value) > 0))
const signature = computed(() => JSON.stringify([voice.value, tone.value, props.targets.map(({ key, text, at }) => [key, text, at])]))

const letters = computed(() => props.targets.reduce((sum, clip) => sum + clip.text.trim().length, 0))
const what = computed(() => ({
  en: `Reads ${props.targets.length} subtitle(s), ${letters.value} characters, and places the voice at their times.${spoken.value.length > 0 ? ' The earlier voice is replaced.' : ''}`,
  ja: `字幕${props.targets.length}つ（${letters.value}文字）を読み上げ、字幕の時間に合わせて置きます。${spoken.value.length > 0 ? '前の声とは入れ替えます。' : ''}`,
}))
const label = computed(() => {
  if (spoken.value.length > 0) return { en: 'Read again with an AI voice', ja: 'AIの声で読み上げ直す' }
  return { en: 'Read with an AI voice', ja: 'AIの声で読み上げる' }
})

function run() {
  const only = props.targets.length === 1 ? props.targets[0]?.text.trim().replace(/\s+/g, ' ').slice(0, 40) : ''
  return askVoice(props.targets, voice.value, tone.value, only || title.value || t({ en: 'Voice for subtitles', ja: '字幕の読み上げ' }))
}
</script>

<template>
  <AiWaiting v-if="wait" :wait="wait" :label="{ en: 'Making the voice', ja: '読み上げの声を作っています' }" />
  <template v-else>
    <p v-if="differs" class="voice-note">{{ t({ en: 'The voice and the text differ. The voice reads the earlier text.', ja: '声と文字が違います。声は、直す前の文のままです。' }) }}</p>
    <p v-if="long.length > 0" class="voice-note">
      {{ t({ en: 'The voice goes on after the text disappears.', ja: '文字が消えたあとも、声が続きます。' }) }}
      <button type="button" class="button-quiet inline" @click="extendSubtitles(new Set(long.map((clip) => clip.key)))">{{ t({ en: 'Extend to the end of the voice', ja: '声の終わりまで延ばす' }) }}</button>
    </p>
    <label class="side-field">
      <span class="side-label">{{ t({ en: 'AI voice', ja: 'AIの声' }) }}</span>
      <select v-model="voice">
        <option v-for="option in NARRATION_VOICES" :key="option.value" :value="option.value">{{ t(option.label) }}</option>
      </select>
    </label>
    <label class="side-field">
      <span class="side-label">{{ t({ en: 'Tone of voice', ja: '声の調子' }) }}</span>
      <select v-model="tone">
        <option v-for="option in VOICE_TONES" :key="option" :value="option">{{ t(VOICE_TONE_LABELS[option]) }}</option>
      </select>
    </label>
    <AiAction purpose="speech" :label="label" :what="what" :signature="signature" :problem="problem" :run="run" />
  </template>
</template>
