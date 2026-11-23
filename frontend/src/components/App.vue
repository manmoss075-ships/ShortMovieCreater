<script setup lang="ts">
import { onMounted } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { hashOf, TABS, type Tab } from '../modules/navigation.ts'
import type { ApiState } from '../types/api.ts'
import AssetsPage from './AssetsPage.vue'
import CreatePage from './CreatePage.vue'
import SettingsPage from './SettingsPage.vue'
import TasksPage from './TasksPage.vue'

const LABELS: Record<ApiState, string> = {
  checking: '確認中…',
  ok: '接続OK',
  error: '接続できません',
}

const { api } = useApiHealth()
const { runningCount, refresh } = useJobs()
const { tab, createTab, go } = useNavigation()

// 上部のタブの行き先。「動画を作成」は、中で最後に開いていたタブへ
function hrefOf(id: Tab): string {
  return hashOf({ tab: id, createTab: createTab.value })
}

// 画面を開き直しても、バックエンドに残っているタスクを一覧に出す
onMounted(refresh)
</script>

<template>
  <header class="app-header">
    <div class="app-title">
      <h1>ShortMovieCreater</h1>
      <div class="app-status">
        <p>
          バックエンド: <span :class="['status', api]">{{ LABELS[api] }}</span>
        </p>
        <a
          href="#/settings"
          :class="['settings-link', { selected: tab === 'settings' }]"
          :aria-current="tab === 'settings' ? 'page' : undefined"
          @click.prevent="go('settings')"
        >
          設定
        </a>
      </div>
    </div>
    <nav class="tabs" aria-label="ページ">
      <a
        v-for="item in TABS"
        :key="item.id"
        :href="hrefOf(item.id)"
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
    <!-- 作成の入力と台本は、タスクを見ている間も残しておく -->
    <CreatePage v-show="tab === 'create'" />
    <TasksPage v-if="tab === 'tasks'" />
    <AssetsPage v-if="tab === 'assets'" />
    <SettingsPage v-if="tab === 'settings'" />
  </main>
</template>
