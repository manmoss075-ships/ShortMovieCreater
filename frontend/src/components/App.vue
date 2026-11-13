<script setup lang="ts">
import { onMounted } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useVideoJobs } from '../composables/useVideoJobs.ts'
import type { ApiState } from '../types/api.ts'
import ScriptForm from './ScriptForm.vue'
import TaskDetail from './TaskDetail.vue'
import TaskSidebar from './TaskSidebar.vue'

const LABELS: Record<ApiState, string> = {
  checking: '確認中…',
  ok: '接続OK',
  error: '接続できません',
}

const { api } = useApiHealth()
const { selectedJobId, selectedJob, refresh, openCreate } = useVideoJobs()

// 画面を開き直しても、バックエンドに残っているタスクを一覧に出す
onMounted(refresh)
</script>

<template>
  <div class="layout">
    <TaskSidebar />
    <main>
      <h1>ShortMovieCreater</h1>
      <p>
        バックエンド: <span :class="['status', api]">{{ LABELS[api] }}</span>
      </p>

      <!-- タスクの画面を見ている間も、作成の画面の入力と台本は残しておく -->
      <ScriptForm v-show="selectedJobId === null" />

      <TaskDetail v-if="selectedJob" :job="selectedJob" />
      <section v-else-if="selectedJobId !== null">
        <p class="note">
          このタスクは見つかりません。バックエンドを再起動すると、タスクの記録は消えます（完成済みの動画は
          backend/data/videos/ に残っています）。
        </p>
        <button type="button" class="link" @click="openCreate">作成の画面に戻る</button>
      </section>
    </main>
  </div>
</template>
