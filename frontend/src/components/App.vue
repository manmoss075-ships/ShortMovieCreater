<script setup lang="ts">
import { onMounted } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { TABS } from '../modules/navigation.ts'
import type { ApiState } from '../types/api.ts'
import AssetsPage from './AssetsPage.vue'
import ScriptForm from './ScriptForm.vue'
import TasksPage from './TasksPage.vue'

const LABELS: Record<ApiState, string> = {
  checking: '確認中…',
  ok: '接続OK',
  error: '接続できません',
}

const { api } = useApiHealth()
const { runningCount, refresh } = useJobs()
const { tab, go } = useNavigation()

// 画面を開き直しても、バックエンドに残っているタスクを一覧に出す
onMounted(refresh)
</script>

<template>
  <header class="app-header">
    <div class="app-title">
      <h1>ShortMovieCreater</h1>
      <p>
        バックエンド: <span :class="['status', api]">{{ LABELS[api] }}</span>
      </p>
    </div>
    <nav class="tabs" aria-label="ページ">
      <a
        v-for="item in TABS"
        :key="item.id"
        :href="`#/${item.id}`"
        :class="['tab', { selected: tab === item.id }]"
        :aria-current="tab === item.id ? 'page' : undefined"
        @click.prevent="go(item.id)"
      >
        {{ item.label }}
        <span v-if="item.id === 'tasks' && runningCount > 0" class="badge" :title="`実行中 ${runningCount}件`">{{
          runningCount
        }}</span>
      </a>
    </nav>
  </header>

  <main :class="`page-${tab}`">
    <!-- 作成のページの入力と台本は、ほかのタブを見ている間も残しておく -->
    <ScriptForm v-show="tab === 'create'" />
    <TasksPage v-if="tab === 'tasks'" />
    <AssetsPage v-if="tab === 'assets'" />
  </main>
</template>
