<script setup lang="ts">
import { onMounted } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { hashOf, isSettingsTab, TABS, type Tab } from '../modules/navigation.ts'
import AppFooter from './AppFooter.vue'
import AssetsPage from './AssetsPage.vue'
import BeatMaker from './BeatMaker.vue'
import ConcatForm from './ConcatForm.vue'
import CreatePage from './CreatePage.vue'
import LightningBackground from './LightningBackground.vue'
import SettingsPage from './SettingsPage.vue'
import TasksPage from './TasksPage.vue'

const { api, check } = useApiHealth()
const { runningCount, refresh } = useJobs()
const { tab, createTab, go } = useNavigation()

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
  <LightningBackground />

  <header class="app-header">
    <div class="app-title">
      <h1>
        <svg class="logo-bolt" viewBox="0 0 16 20" aria-hidden="true">
          <path d="M10 0 1 11h6l-2 9 10-12H9l3-8z" />
        </svg>
        <span>Short<em>Movie</em>Creater</span>
      </h1>
      <!-- 接続の状況は設定のページに出す。つながらないときだけ、ここに印を出して気づけるようにする -->
      <a
        href="#/settings"
        :class="['settings-link', { selected: isSettingsTab(tab) }]"
        :aria-current="isSettingsTab(tab) ? 'page' : undefined"
        :title="api === 'error' ? 'バックエンドに接続できません' : undefined"
        @click.prevent="go('settings')"
      >
        設定
        <span v-if="api === 'error'" class="alert-dot" aria-label="バックエンドに接続できません" />
      </a>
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
    <!-- タブの下を走る稲妻の線（飾り） -->
    <svg class="header-bolt" viewBox="0 0 1000 14" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 7 L28 3 L58 9 L77 1 L112 1 L141 5 L160 5 L184 1 L204 13 L235 1 L260 1 L295 13 L314 5 L335 3 L373 9 L409 1 L445 5 L475 1 L500 1 L535 3 L562 13 L584 5 L605 5 L632 5 L671 3 L692 5 L728 9 L752 11 L773 5 L813 1 L849 1 L886 3 L919 9 L954 13 L982 13 L1000 13" vector-effect="non-scaling-stroke" />
    </svg>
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
