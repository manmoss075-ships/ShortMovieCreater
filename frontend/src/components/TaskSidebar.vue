<script setup lang="ts">
import { ref } from 'vue'
import { useJobs } from '../composables/useJobs.ts'
import { formatElapsed, kindLabel, STATUS_LABELS } from '../modules/job.ts'

const { jobs, selectedJobId, runningCount, openJob, openCreate } = useJobs()

// タスク欄を開いているか
const open = ref(true)
</script>

<template>
  <aside :class="['sidebar', { closed: !open }]" aria-label="タスク">
    <div class="sidebar-head">
      <button
        type="button"
        class="sidebar-toggle"
        :aria-expanded="open"
        :aria-label="open ? 'タスク欄を閉じる' : 'タスク欄を開く'"
        :title="open ? 'タスク欄を閉じる' : 'タスク欄を開く'"
        @click="open = !open"
      >
        {{ open ? '«' : '»' }}
      </button>
      <h2 v-if="open">タスク</h2>
      <span v-if="runningCount > 0" class="badge" :title="`実行中 ${runningCount}件`">{{ runningCount }}</span>
    </div>

    <template v-if="open">
      <button type="button" :class="['new-task', { selected: selectedJobId === null }]" @click="openCreate">
        ＋ 新しく作る
      </button>

      <p v-if="jobs.length === 0" class="empty">動画を作ったり、YouTubeから取り込んだりすると、ここにタスクが並びます。</p>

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
    </template>
  </aside>
</template>
