<script setup lang="ts">
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { formatCreatedAt, kindLabel, STATUS_LABELS } from '../modules/job.ts'

const { jobs, selectedJobId, openJob } = useJobs()
const { go } = useNavigation()
const { t, intl } = useLocale()
</script>

<template>
  <!-- タスクの一覧の表。タスクが無くても見出しの行は出し、その下に空のことを伝える -->
  <div class="task-table-wrap">
    <table class="task-table" :aria-label="t({ en: 'Task list', ja: 'タスクの一覧' })">
      <thead>
        <tr>
          <th scope="col">{{ t({ en: 'Task', ja: 'タスク' }) }}</th>
          <th scope="col">{{ t({ en: 'Kind', ja: '種類' }) }}</th>
          <th scope="col">{{ t({ en: 'Status', ja: '状態' }) }}</th>
          <th scope="col">{{ t({ en: 'Created', ja: '作成日時' }) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="jobs.length === 0">
          <td colspan="4" class="task-table-empty">
            {{
              t({
                en: 'No tasks yet. Tasks appear here when you make a video or import one from YouTube.',
                ja: 'まだタスクはありません。動画を作ったり、YouTubeから取り込んだりすると、ここに並びます。',
              })
            }}
            <a href="#/projects" @click.prevent="go('projects')">{{ t({ en: 'Make a video from Projects →', ja: '「作品」で動画を作り始める →' }) }}</a>
          </td>
        </tr>
        <!-- 行のどこを押しても開く。キーボードでは、タスク名のボタンで開く -->
        <tr
          v-for="job in jobs"
          v-else
          :key="job.id"
          :class="{ selected: job.id === selectedJobId }"
          @click="openJob(job.id)"
        >
          <td class="task-table-title">
            <button type="button" :aria-current="job.id === selectedJobId ? 'page' : undefined" @click.stop="openJob(job.id)">
              <span :class="['dot', job.status]" aria-hidden="true" />
              <span>{{ job.title }}</span>
            </button>
          </td>
          <td>{{ t(kindLabel(job)) }}</td>
          <td>{{ t(STATUS_LABELS[job.status]) }}</td>
          <td>{{ formatCreatedAt(job.created_at, intl) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
