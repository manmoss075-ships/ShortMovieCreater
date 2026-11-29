<script setup lang="ts">
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { formatElapsed, kindLabel, STATUS_LABELS } from '../modules/job.ts'
import type { Job } from '../types/api.ts'

const { jobs, selectedJobId, openJob } = useJobs()
const { t } = useLocale()

// 一覧の2行目に出す、種類・状態・経過時間
function meta(job: Job): string {
  const parts = [t(kindLabel(job)), t(STATUS_LABELS[job.status]), t(formatElapsed(job.elapsed_seconds))]
  return parts.join(t({ en: ' · ', ja: '・' }))
}
</script>

<template>
  <nav class="task-list task-panel" :aria-label="t({ en: 'Task list', ja: 'タスクの一覧' })">
    <!-- タスクが無くても、一覧の枠と見出しは出しておく -->
    <h2 class="task-panel-title">
      {{ t({ en: 'Tasks', ja: 'タスク' }) }}
      <span class="task-count">{{ jobs.length }}</span>
    </h2>
    <p v-if="jobs.length === 0" class="empty">
      {{
        t({
          en: 'Tasks appear here when you make a video or import one from YouTube.',
          ja: '動画を作ったり、YouTubeから取り込んだりすると、ここにタスクが並びます。',
        })
      }}
    </p>

    <ul v-else class="tasks">
      <li v-for="job in jobs" :key="job.id">
        <button
          type="button"
          :class="['task', { selected: job.id === selectedJobId }]"
          :aria-current="job.id === selectedJobId ? 'page' : undefined"
          @click="openJob(job.id)"
        >
          <span :class="['dot', job.status]" aria-hidden="true" />
          <span class="task-text">
            <span class="task-title">{{ job.title }}</span>
            <span class="task-meta"
              >{{ meta(job) }}</span
            >
          </span>
        </button>
      </li>
    </ul>
  </nav>
</template>
