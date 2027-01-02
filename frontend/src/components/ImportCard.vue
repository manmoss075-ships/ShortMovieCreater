<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import type { YoutubeImportJob } from '../types/api.ts'

// YouTube から取り込んでいる途中のカード。取り込み終わると作品になる
const props = defineProps<{ job: YoutubeImportJob }>()

const { dismissImport } = useProjectStart()
const { t } = useLocale()

// 取り込んでいる途中のものは、間違えて押しても止まらないよう確かめる
function onDismiss() {
  const question = t({ en: 'Cancel this import?', ja: 'この取り込みをやめますか？' })
  if (props.job.status !== 'running' || window.confirm(question)) void dismissImport(props.job.id)
}
</script>

<template>
  <li class="project-card project-importing">
    <span class="project-cover">
      <span v-if="job.status === 'failed'" class="project-import-error" role="alert">{{ job.error }}</span>
      <span v-else class="progress" role="progressbar" :aria-label="t({ en: 'Importing from YouTube', ja: 'YouTubeから取り込み中' })" />
    </span>
    <span class="project-card-text">
      <strong :title="job.title">{{ job.title }}</strong>
      <small>{{ job.status === 'failed' ? t({ en: 'Import failed', ja: '取り込めませんでした' }) : t({ en: 'Importing', ja: '取り込み中' }) }}</small>
    </span>
    <button type="button" class="button-quiet inline" @click="onDismiss">
      {{ job.status === 'failed' ? t({ en: 'Close', ja: '閉じる' }) : t({ en: 'Cancel', ja: 'やめる' }) }}
    </button>
  </li>
</template>
