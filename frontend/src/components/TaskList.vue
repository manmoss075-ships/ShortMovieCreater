<script setup lang="ts">
import { useJobs } from '../composables/useJobs.ts'
import { formatElapsed, kindLabel, STATUS_LABELS } from '../modules/job.ts'

const { jobs, selectedJobId, concatOpen, openJob, openConcat } = useJobs()
</script>

<template>
  <nav class="task-list" aria-label="タスクの一覧">
    <button
      type="button"
      :class="['task', 'concat-open', { selected: concatOpen }]"
      :aria-current="concatOpen ? 'page' : undefined"
      @click="openConcat"
    >
      ＋ 動画をつなげる
    </button>

    <p v-if="jobs.length === 0" class="empty">
      動画を作ったり、YouTubeから取り込んだりすると、ここにタスクが並びます。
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
              >{{ kindLabel(job) }}・{{ STATUS_LABELS[job.status] }}・{{ formatElapsed(job.elapsed_seconds) }}</span
            >
          </span>
        </button>
      </li>
    </ul>
  </nav>
</template>
