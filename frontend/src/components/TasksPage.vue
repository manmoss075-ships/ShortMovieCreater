<script setup lang="ts">
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import TaskDetail from './TaskDetail.vue'
import TaskList from './TaskList.vue'

const { selectedJobId, selectedJob } = useJobs()
const { t } = useLocale()
</script>

<template>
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
    <p v-else class="placeholder">
      {{
        t({
          en: 'Choose a task from the list on the left to see its progress and the finished video here.',
          ja: '左の一覧からタスクを選ぶと、ここに進み具合とできた動画が出ます。',
        })
      }}
    </p>
  </div>
</template>
