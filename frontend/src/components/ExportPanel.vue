<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useProjectExport } from '../composables/useProjectExport.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { removeVideo } from '../composables/useVideoRemoval.ts'
import { formatElapsed } from '../modules/job.ts'
import { formatDayTime } from '../modules/project.ts'
import { formatDuration, videoName } from '../modules/video.ts'
import type { Video } from '../types/api.ts'
import SavedVideoThumbnail from './SavedVideoThumbnail.vue'

// 書き出しの欄。進み具合と、この作品から作った動画を出す
// canMake は、いまの内容で書き出せるか（クリップがあるなど）
defineProps<{ canMake: boolean }>()

const { panelOpen, exporting, job, exported, failure, justFinished, start, cancel } = useProjectExport()
const { reload, openVideo, error: videoError } = useVideoLibrary()
const { removeError } = useJobs()
const { t } = useLocale()

onMounted(() => void reload())

function onCancel() {
  if (window.confirm(t({ en: 'Cancel this export?', ja: '書き出しをやめますか？' }))) void cancel()
}

// 続けて押して、2回消さないように
const removing = ref(false)

async function onRemove(video: Video) {
  removing.value = true
  await removeVideo(video)
  removing.value = false
}

function meta(video: Video): string {
  const orientation = video.orientation === 'vertical' ? { en: 'vertical', ja: '縦' } : { en: 'horizontal', ja: '横' }
  return `${formatDuration(video.duration_seconds)}${t({ en: ' · ', ja: '・' })}${t(orientation)}`
}
</script>

<template>
  <aside class="export-panel" :aria-label="t({ en: 'Export', ja: '書き出し' })">
    <div class="export-head">
      <h2>{{ t({ en: 'Export', ja: '書き出し' }) }}</h2>
      <button type="button" class="link" @click="panelOpen = false">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
    </div>

    <div v-if="exporting" class="export-progress">
      <strong role="status">{{ t({ en: 'Making a new version', ja: '新しい版を作っています' }) }}</strong>
      <div class="progress" role="progressbar" :aria-label="t({ en: 'Exporting', ja: '書き出し中' })" />
      <p>
        <template v-if="job?.status === 'running'">{{
          t({ en: `${formatElapsed(job.elapsed_seconds).en} elapsed. `, ja: `${formatElapsed(job.elapsed_seconds).ja}経過。` })
        }}</template
        >{{ t({ en: 'You can keep editing.', ja: 'このまま編集を続けられます。' }) }}
      </p>
      <button v-if="job?.status === 'running'" type="button" class="quiet-button" @click="onCancel">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
    </div>
    <div v-else-if="failure" class="export-progress">
      <p class="error" role="alert">{{ t(failure) }}</p>
      <button type="button" class="quiet-button" :disabled="!canMake" @click="start">{{ t({ en: 'Try again', ja: 'もう一度' }) }}</button>
    </div>
    <p v-else-if="justFinished" class="export-done" role="status">{{ t({ en: 'Exported.', ja: '書き出しました。' }) }}</p>
    <p v-if="removeError" class="error" role="alert">{{ removeError }}</p>

    <template v-if="exported.length > 0">
      <h3>{{ t({ en: 'Videos from this project', ja: 'この作品から作った動画' }) }}</h3>
      <ul>
        <li v-for="video in exported" :key="video.id">
          <button type="button" class="export-play" :aria-label="t({ en: `Play ${videoName(video)}`, ja: `${videoName(video)}を再生` })" @click="openVideo(video.id)">
            <SavedVideoThumbnail :video="video" />
          </button>
          <span class="export-when">
            {{ t(formatDayTime(video.created_at)) }}
            <small>{{ meta(video) }}</small>
          </span>
          <span class="export-actions">
            <a :href="video.url" download class="quiet-button">{{ t({ en: 'Save', ja: '保存' }) }}</a>
            <button type="button" class="link" :disabled="removing" @click="onRemove(video)">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
          </span>
        </li>
      </ul>
    </template>
    <p v-if="videoError" class="error" role="alert">{{ videoError }}</p>
    <p class="note">
      {{
        t({
          en: 'When you edit the project and export again, a new version is added here. Earlier versions stay.',
          ja: '作品を直して書き出し直すと、ここに新しい版が増えます。前の版も残ります。',
        })
      }}
    </p>
  </aside>
</template>
