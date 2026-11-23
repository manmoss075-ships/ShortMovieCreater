<script setup lang="ts">
import { useJobs } from '../composables/useJobs.ts'
import TaskDetail from './TaskDetail.vue'
import TaskList from './TaskList.vue'

const { selectedJobId, selectedJob } = useJobs()
</script>

<template>
  <div class="tasks-page">
    <TaskList />

    <TaskDetail v-if="selectedJob" :job="selectedJob" />
    <p v-else-if="selectedJobId !== null" class="note">
      このタスクは見つかりません。バックエンドを再起動すると、タスクの記録は消えます（できた動画は
      backend/data/videos/、取り込んだ素材は backend/data/assets/ に残っています）。
    </p>
    <p v-else class="placeholder">左の一覧からタスクを選ぶと、ここに進み具合とできた動画が出ます。</p>
  </div>
</template>
