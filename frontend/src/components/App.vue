<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useHeaderHeight } from '../composables/useHeaderHeight.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { hashOf, isSettingsTab, TABS, type Tab } from '../modules/navigation.ts'
import AppFooter from './AppFooter.vue'
import AssetsPage from './AssetsPage.vue'
import BeatMaker from './BeatMaker.vue'
import ConcatForm from './ConcatForm.vue'
import CreatePage from './CreatePage.vue'
import NotificationBell from './NotificationBell.vue'
import SettingsPage from './SettingsPage.vue'
import TasksPage from './TasksPage.vue'

const { api, check } = useApiHealth()
const { runningCount, refresh } = useJobs()
const { tab, createTab, go, goCreate } = useNavigation()

// ヘッダーはスクロールしても上に残すので、その高さを測ってほかの要素の位置合わせに使う
const header = ref<HTMLElement | null>(null)
useHeaderHeight(header)

// 上部のタブの行き先。「動画を作成」は、中で最後に開いていたタブへ
function hrefOf(id: Tab): string {
  return hashOf({ tab: id, createTab: createTab.value })
}

// 画面を開いたら、バックエンドへの接続を確かめ、残っているタスクを一覧に出す
onMounted(() => {
  void check()
  void refresh()
})
</script>

<template>
  <header ref="header" class="app-header">
    <div class="app-title">
      <h1>
        <!-- 題字を押すと、ホーム（「動画を作成」のふだんの YouTube の画面）に戻る -->
        <a href="#/create/youtube" class="home-link" title="ホームへ" @click.prevent="goCreate('youtube')">
          Short<em>Movie</em>Creater
        </a>
      </h1>
      <!-- 題字・タブ・通知・設定を1段に並べる -->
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
      <!-- タスクが終わったなどの知らせ -->
      <NotificationBell />
      <!-- 接続の状況は設定のページに出す。つながらないときだけ、ここに印を出して気づけるようにする -->
      <a
        href="#/settings"
        :class="['icon-button', { selected: isSettingsTab(tab) }]"
        :aria-current="isSettingsTab(tab) ? 'page' : undefined"
        :aria-label="api === 'error' ? '設定（バックエンドに接続できません）' : '設定'"
        :title="api === 'error' ? 'バックエンドに接続できません' : '設定'"
        @click.prevent="go('settings')"
      >
        <!-- 歯車 -->
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path
            d="M10.3 3h3.4l.5 2.4 1.6.9 2.3-.8 1.7 2.9-1.8 1.6v1.9l1.8 1.6-1.7 2.9-2.3-.8-1.6.9-.5 2.4h-3.4l-.5-2.4-1.6-.9-2.3.8-1.7-2.9 1.8-1.6v-1.9L4.2 8.4l1.7-2.9 2.3.8 1.6-.9.5-2.4Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linejoin="round"
          />
          <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.6" />
        </svg>
        <span v-if="api === 'error'" class="alert-dot" aria-hidden="true" />
      </a>
    </div>
  </header>

  <main :class="`page-${tab}`">
    <!-- 作成の入力と台本は、タスクを見ている間も残しておく -->
    <CreatePage v-show="tab === 'create'" />
    <ConcatForm v-if="tab === 'concat'" />
    <!-- 打ち込み中のビートは、ほかのタブを見ている間も残しておく -->
    <BeatMaker v-show="tab === 'beats'" />
    <TasksPage v-if="tab === 'tasks'" />
    <AssetsPage v-if="tab === 'assets'" />
    <!-- 使い方は設定のページの中のタブ -->
    <SettingsPage v-if="isSettingsTab(tab)" />
  </main>

  <AppFooter />
</template>
