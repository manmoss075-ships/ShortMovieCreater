<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useProjectAi } from '../composables/useProjectAi.ts'
import { useProjectAiState } from '../composables/useProjectAiState.ts'
import type { VideoClip } from '../modules/movie.ts'
import { sceneAiSeconds } from '../modules/projectAi.ts'
import { MAX_SECONDS } from '../modules/video.ts'
import AiAction from './AiAction.vue'
import AiWaiting from './AiWaiting.vue'

// 選んだ場面の映像を、AIに作ってもらう欄。押すまでは、ボタンだけを出す
const props = defineProps<{ clip: VideoClip }>()

const { orientation } = useMovieEditor()
const { askScene } = useProjectAi()
const { sceneWait } = useProjectAiState()
const { t } = useLocale()

const open = ref(false)
const text = ref('')
const wait = computed(() => sceneWait(props.clip.key))
const seconds = computed(() => sceneAiSeconds(props.clip.seconds))

const problem = computed(() => (text.value.trim() === '' ? { en: 'Describe the picture you want.', ja: 'どんな映像にするかを書いてください。' } : null))
const what = computed(() => ({
  en: `Makes a ${seconds.value}-second video, then puts it in this scene.`,
  ja: `${seconds.value}秒の動画を1本作り、できたらこの場面の映像と入れ替えます。`,
}))

function run() {
  return askScene(props.clip.key, text.value, seconds.value ?? MAX_SECONDS)
}
</script>

<template>
  <div class="side-ai">
    <AiWaiting v-if="wait" :wait="wait" :label="{ en: 'Making this scene with AI', ja: 'この場面をAIで作っています' }" />
    <button v-else-if="!open" type="button" class="quiet-button wide" @click="open = true">{{ t({ en: 'Make this scene with AI…', ja: 'この場面をAIで作る…' }) }}</button>
    <p v-else-if="seconds === null" class="hint">
      {{
        t({
          en: `This scene is ${clip.seconds} seconds long. The AI can make up to ${MAX_SECONDS} seconds at once. Shorten or split the scene first.`,
          ja: `この場面は${clip.seconds}秒です。AIが1回で作れるのは${MAX_SECONDS}秒までなので、先に場面を縮めるか、分けてください。`,
        })
      }}
    </p>
    <template v-else>
      <label class="side-field">
        <span class="side-label">{{ t({ en: 'Picture to make', ja: '作ってほしい映像' }) }}</span>
        <textarea v-model="text" rows="3" maxlength="1000" :placeholder="t({ en: 'e.g. Coffee being poured, close up, morning light', ja: '例: 朝の光の中で、コーヒーを注ぐ手元のアップ' })" />
      </label>
      <p v-if="seconds > clip.seconds" class="hint">
        {{
          t({
            en: `The AI makes whole seconds, 3 or more. It makes ${seconds} seconds, and this scene uses the first ${clip.seconds}.`,
            ja: `AIは3秒以上の、1秒きざみでしか作れません。${seconds}秒で作り、この場面では先頭の${clip.seconds}秒を使います。`,
          })
        }}
      </p>
      <AiAction purpose="video" :label="{ en: 'Make this scene', ja: 'この場面を作る' }" :what="what" :signature="`${text}\n${orientation}`" :seconds="seconds" :problem="problem" :run="run" />
    </template>
  </div>
</template>
