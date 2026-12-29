<script setup lang="ts">
import { computed } from 'vue'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useVideoEdit } from '../composables/useVideoEdit.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import type { Localized } from '../modules/i18n.ts'
import { formatElapsed, stopQuestion } from '../modules/job.ts'
import type { Video } from '../types/api.ts'
import AiAction from './AiAction.vue'

// 作ってある動画を、AIに直してもらう欄。頼んだあとも、進み具合と結果をここに出す
const props = defineProps<{ video: Video }>()

const { instructions, latest, ask } = useVideoEdit(props.video.id)
const { removeJob, removeError } = useJobs()
const { videos, openVideo } = useVideoLibrary()
const { t } = useLocale()

const seconds = computed(() => Math.round(props.video.duration_seconds * 10) / 10)
const problem = computed<Localized | null>(() =>
  instructions.value.trim() ? null : { en: 'Write what to change first.', ja: '先に、どこをどう直すかを書いてください。' },
)
// できた動画。消したものは出さない
const made = computed(() => videos.value.find((video) => video.id === latest.value?.video?.id) ?? null)

function onStop() {
  if (latest.value && window.confirm(t(stopQuestion(latest.value)))) void removeJob(latest.value.id)
}
</script>

<template>
  <div class="video-edit">
    <div v-if="latest?.status === 'running'" class="ai-waiting">
      <strong role="status">{{ t({ en: 'The AI is editing this video', ja: 'AIがこの動画を直しています' }) }}</strong>
      <div class="progress" role="progressbar" :aria-label="t({ en: 'Editing the video', ja: '動画を直しています' })" />
      <p class="hint">
        {{
          t({
            en: `${formatElapsed(latest.elapsed_seconds).en} elapsed. You can close this. The bell at the top tells you when it is done.`,
            ja: `${formatElapsed(latest.elapsed_seconds).ja}経過。閉じても大丈夫です。できたら上のベルで知らせます。`,
          })
        }}
      </p>
      <button type="button" class="button-quiet inline" @click="onStop">{{ t({ en: 'Stop waiting', ja: '待つのをやめる' }) }}</button>
    </div>
    <template v-else>
      <p v-if="latest?.status === 'failed'" class="error" role="alert">
        {{ t({ en: 'The AI could not edit this video.', ja: 'AIはこの動画を直せませんでした。' }) }} {{ latest.error }}
        <button type="button" class="button-quiet inline" @click="removeJob(latest.id)">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
      </p>
      <p v-else-if="made" role="status">
        {{ t({ en: 'The edited video is ready.', ja: '直した動画ができました。' }) }}
        <button type="button" class="button-quiet inline" @click="openVideo(made.id)">{{ t({ en: 'Watch it', ja: '直した動画を見る' }) }}</button>
      </p>
      <label class="side-field">
        <span class="side-label">{{ t({ en: 'What to change', ja: 'どこをどう直すか' }) }}</span>
        <textarea v-model="instructions" rows="2" maxlength="1000" :placeholder="t({ en: 'e.g. Make the background a sunset sky', ja: '例: 背景を夕焼けの空にして' })" />
      </label>
      <AiAction
        purpose="video"
        :label="{ en: 'Edit with AI', ja: 'AIで直す' }"
        :what="{
          en: `Makes one new video, changed as written. This video is kept. The AI decides the length, so it may differ from ${seconds} seconds.`,
          ja: `書いたとおりに直した、新しい動画を1本作ります。この動画は残ります。長さはAIが決めるので、${seconds}秒から変わることがあります。`,
        }"
        :signature="`${video.id}${instructions}`"
        :seconds="seconds"
        input="video"
        :problem="problem"
        :run="ask"
      />
    </template>
    <p v-if="removeError" class="error" role="alert">{{ removeError }}</p>
  </div>
</template>
