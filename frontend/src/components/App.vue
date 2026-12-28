<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useHeaderHeight } from '../composables/useHeaderHeight.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieDraft } from '../composables/useMovieDraft.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { CANNOT_CONNECT } from '../modules/apiError.ts'
import { isSettingsTab } from '../modules/navigation.ts'
import AppFooter from './AppFooter.vue'
import AssetsIcon from './AssetsIcon.vue'
import AssetsPage from './AssetsPage.vue'
import BeatMaker from './BeatMaker.vue'
import CreatePage from './CreatePage.vue'
import HeaderMenu from './HeaderMenu.vue'
import NarrationPage from './NarrationPage.vue'
import NotificationBell from './NotificationBell.vue'
import ProjectPage from './ProjectPage.vue'
import ProjectsPage from './ProjectsPage.vue'
import ScriptForm from './ScriptForm.vue'
import SettingsPage from './SettingsPage.vue'
import TasksPage from './TasksPage.vue'
import UndoNotice from './UndoNotice.vue'
import VerticalPage from './VerticalPage.vue'
import VideoDialog from './VideoDialog.vue'

const { api, check } = useApiHealth()
const { refresh } = useJobs()
const { tab, projectId, go } = useNavigation()
const { t, loadPreference } = useLocale()
const { moveMovieDraft } = useMovieDraft()
const { reload: reloadProjects } = useProjects()
const { selected: selectedVideo, closeVideo } = useVideoLibrary()

// 大きく再生している動画は、ほかの画面に移ったら閉じる
watch([tab, projectId], closeVideo)

// ヘッダーはスクロールしても上に残すので、その高さを測ってほかの要素の位置合わせに使う
const header = ref<HTMLElement | null>(null)
useHeaderHeight(header)

// 画面を開いたら、バックエンドへの接続を確かめ、残っているタスクを一覧に出す
onMounted(() => {
  void loadPreference()
  void check()
  void refresh()
  void reloadProjects()
  // 作品ができる前の編集が残っていれば、作品にして移す
  void moveMovieDraft()
})
</script>

<template>
  <header ref="header" class="app-header">
    <div class="app-title">
      <h1>
        <!-- 題字を押すと、作品の一覧に戻る -->
        <a href="#/projects" class="home-link" :title="t({ en: 'Projects', ja: '作品へ' })" @click.prevent="go('projects')">
          ShortMovieCreater
        </a>
      </h1>
      <!-- 題字・メニュー（作品・Jobs を含む）・素材・通知・設定を1段に並べる -->
      <HeaderMenu />
      <!-- 素材 -->
      <a
        href="#/assets"
        :class="['icon-button', { selected: tab === 'assets' }]"
        :aria-current="tab === 'assets' ? 'page' : undefined"
        :aria-label="t({ en: 'Assets', ja: '素材' })"
        :title="t({ en: 'Assets', ja: '素材' })"
        @click.prevent="go('assets')"
      >
        <AssetsIcon />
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
            ? `${t({ en: 'Settings', ja: '設定' })}: ${t(CANNOT_CONNECT)}`
            : t({ en: 'Settings', ja: '設定' })
        "
        :title="api === 'error' ? t(CANNOT_CONNECT) : t({ en: 'Settings', ja: '設定' })"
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
    <!-- 取り込みの入力（読み込んだ動画と範囲）は、ほかの画面を見ている間も残しておく -->
    <ProjectsPage v-show="tab === 'projects'" />
    <!-- 作成の入力と台本は、タスクを見ている間も残しておく -->
    <CreatePage v-show="tab === 'create'" />
    <!-- 書きかけの台本は、ほかの画面を見ている間も残しておく -->
    <ScriptForm v-show="tab === 'script'" />
    <!-- 書きかけのナレーションの台本は、ほかの画面を見ている間も残しておく -->
    <NarrationPage v-show="tab === 'narration'" />
    <!-- 縦型の編集中の入力は、タスクを見ている間も残しておく -->
    <VerticalPage v-show="tab === 'vertical'" />
    <!-- 打ち込み中のビートは、ほかのタブを見ている間も残しておく -->
    <BeatMaker v-show="tab === 'beats'" />
    <!-- 開いている作品のタイムラインとプレビューは、ほかのタブを見ている間も残しておく -->
    <ProjectPage v-show="tab === 'project'" />
    <TasksPage v-if="tab === 'jobs'" />
    <AssetsPage v-if="tab === 'assets'" />
    <!-- 使い方は設定のページの中のタブ -->
    <SettingsPage v-if="isSettingsTab(tab)" />
  </main>

  <AppFooter />
  <!-- 作った動画を大きく再生する。別の動画を開いたら、書きかけの名前や指示を持ち越さない -->
  <VideoDialog v-if="selectedVideo" :key="selectedVideo.id" :video="selectedVideo" @close="closeVideo" />
  <!-- 削除したあとの「元に戻す」。どの画面でも同じ場所に出す -->
  <UndoNotice />
</template>
