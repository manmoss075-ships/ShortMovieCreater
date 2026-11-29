<script setup lang="ts">
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import TaskDetail from './TaskDetail.vue'
import TaskList from './TaskList.vue'

const { jobs, selectedJobId, selectedJob } = useJobs()
const { t } = useLocale()
</script>

<template>
  <!-- 上にタスクの一覧の表、その下に選んだタスクの詳細 -->
  <div class="tasks-page">
    <TaskList />

    <TaskDetail v-if="selectedJob" :job="selectedJob" />
    <p v-else-if="selectedJobId !== null" class="note">
      {{
        t({
          en: 'This task was not found. Task records are cleared when the backend restarts (finished videos remain in backend/data/videos/ and imported assets in backend/data/assets/).',
          ja: 'このタスクは見つかりません。バックエンドを再起動すると、タスクの記録は消えます（できた動画は backend/data/videos/、取り込んだ素材は backend/data/assets/ に残っています）。',
        })
      }}
    </p>
    <p v-else-if="jobs.length > 0" class="placeholder">
      {{
        t({
          en: 'Choose a task from the table above to see its progress and the finished video here.',
          ja: '上の表からタスクを選ぶと、ここに進み具合とできた動画が出ます。',
        })
      }}
    </p>
  </div>
</template>
