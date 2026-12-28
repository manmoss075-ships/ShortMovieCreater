<script setup lang="ts">
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import TaskDetail from './TaskDetail.vue'
import TaskList from './TaskList.vue'

const { jobs, selectedJobId, selectedJob } = useJobs()
const { go } = useNavigation()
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
          en: 'This task was not found. Task records are cleared when the app restarts (finished videos and imported assets are kept).',
          ja: 'このタスクは見つかりません。アプリを再起動すると、タスクの記録は消えます（できた動画と、取り込んだ素材は残っています）。',
        })
      }}
      <a href="#/projects" @click.prevent="go('projects')">{{ t({ en: 'See finished videos →', ja: '作った動画を見る →' }) }}</a>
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
