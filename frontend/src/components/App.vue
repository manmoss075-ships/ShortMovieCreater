<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useHeaderHeight } from '../composables/useHeaderHeight.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { isSettingsTab } from '../modules/navigation.ts'
import AppFooter from './AppFooter.vue'
import AssetsPage from './AssetsPage.vue'
import BeatMaker from './BeatMaker.vue'
import ConcatForm from './ConcatForm.vue'
import CreatePage from './CreatePage.vue'
import HeaderMenu from './HeaderMenu.vue'
import NotificationBell from './NotificationBell.vue'
import SettingsPage from './SettingsPage.vue'
import TasksPage from './TasksPage.vue'
import VerticalPage from './VerticalPage.vue'

const { api, check } = useApiHealth()
const { runningCount, refresh } = useJobs()
const { tab, go, goCreate } = useNavigation()
const { t, loadPreference } = useLocale()

// ヘッダーはスクロールしても上に残すので、その高さを測ってほかの要素の位置合わせに使う
const header = ref<HTMLElement | null>(null)
useHeaderHeight(header)

// 画面を開いたら、バックエンドへの接続を確かめ、残っているタスクを一覧に出す
onMounted(() => {
  void loadPreference()
  void check()
  void refresh()
})
</script>

<template>
  <header ref="header" class="app-header">
    <div class="app-title">
      <h1>
        <!-- 題字を押すと、ホーム（「動画を作成」のふだんの YouTube の画面）に戻る -->
        <a href="#/create/youtube" class="home-link" :title="t({ en: 'Home', ja: 'ホームへ' })" @click.prevent="goCreate('youtube')">
          Short<em>Movie</em>Creater
        </a>
      </h1>
      <!-- 題字・メニュー・タスク・素材・通知・設定を1段に並べる -->
      <HeaderMenu />
      <!-- タスク。実行中の数を右上に出す -->
      <a
        href="#/tasks"
        :class="['icon-button', { selected: tab === 'tasks' }]"
        :aria-current="tab === 'tasks' ? 'page' : undefined"
        :aria-label="
          runningCount > 0
            ? t({ en: `Tasks (${runningCount} running)`, ja: `タスク（実行中 ${runningCount}件）` })
            : t({ en: 'Tasks', ja: 'タスク' })
        "
        :title="t({ en: 'Tasks', ja: 'タスク' })"
        @click.prevent="go('tasks')"
      >
        <!-- チェックの付いた一覧 -->
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path
            d="M4 6.5l1.5 1.5 2.5-3M4 12.5l1.5 1.5 2.5-3M4 18.5l1.5 1.5 2.5-3M11 7h9M11 13h9M11 19h9"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span v-if="runningCount > 0" class="badge icon-badge" aria-hidden="true">{{ runningCount }}</span>
      </a>
      <!-- 素材 -->
      <a
        href="#/assets"
        :class="['icon-button', { selected: tab === 'assets' }]"
        :aria-current="tab === 'assets' ? 'page' : undefined"
        :aria-label="t({ en: 'Assets', ja: '素材' })"
        :title="t({ en: 'Assets', ja: '素材' })"
        @click.prevent="go('assets')"
      >
        <!-- 写真 -->
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.6" />
          <circle cx="9" cy="10" r="1.6" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M4 17l5-4.5 3.5 3 3-2.5L20 17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
        </svg>
      </a>
      <!-- タスクが終わったなどの知らせ -->
      <NotificationBell />
      <!-- 接続の状況は設定のページに出す。つながらないときだけ、ここに印を出して気づけるようにする -->
      <a
        href="#/settings"
        :class="['icon-button', { selected: isSettingsTab(tab) }]"
        :aria-current="isSettingsTab(tab) ? 'page' : undefined"
        :aria-label="
          api === 'error'
            ? t({ en: 'Settings (cannot connect to the backend)', ja: '設定（バックエンドに接続できません）' })
            : t({ en: 'Settings', ja: '設定' })
        "
        :title="
          api === 'error'
            ? t({ en: 'Cannot connect to the backend', ja: 'バックエンドに接続できません' })
            : t({ en: 'Settings', ja: '設定' })
        "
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
    <!-- 縦型の編集中の入力は、タスクを見ている間も残しておく -->
    <VerticalPage v-show="tab === 'vertical'" />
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
