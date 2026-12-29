<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useHeaderHeight } from '../composables/useHeaderHeight.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useDraftMoves } from '../composables/useDraftMoves.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { currentLink } from '../modules/navigation.ts'
import AppFooter from './AppFooter.vue'
import AssetsPage from './AssetsPage.vue'
import BeatMaker from './BeatMaker.vue'
import FileDropHint from './FileDropHint.vue'
import HeaderLinks from './HeaderLinks.vue'
import NotificationBell from './NotificationBell.vue'
import ProjectPage from './ProjectPage.vue'
import ProjectsPage from './ProjectsPage.vue'
import SettingsPage from './SettingsPage.vue'
import StartStage from './StartStage.vue'
import UndoNotice from './UndoNotice.vue'
import VideoDialog from './VideoDialog.vue'

const { api, check } = useApiHealth()
const { refresh } = useJobs()
const { tab, projectId } = useNavigation()
const { openCreate } = useProjectEditor()
const { t, loadPreference } = useLocale()
const { moveDrafts } = useDraftMoves()
const { reload: reloadProjects } = useProjects()
const { selected: selectedVideo, closeVideo } = useVideoLibrary()

// 大きく再生している動画は、ほかの画面に移ったら閉じる
watch([tab, projectId], closeVideo)

// ヘッダーはスクロールしても上に残すので、その高さを測ってほかの要素の位置合わせに使う
const header = ref<HTMLElement | null>(null)
useHeaderHeight(header)

// 画面を開いたら、バックエンドへの接続を確かめ、まだ進んでいるものを調べる
onMounted(() => {
  void loadPreference()
  void check()
  void refresh()
  void reloadProjects()
  // 前の画面の書きかけが残っていれば、作品にして移す
  void moveDrafts()
})
</script>

<template>
  <header ref="header" class="app-header">
    <div class="app-title">
      <h1>
        <!-- 題字を押すと、「制作」と同じ画面を開く -->
        <a href="#/new" class="home-link" :title="t({ en: 'Create', ja: '制作へ' })" @click.prevent="openCreate">
          ShortMovieCreater
        </a>
      </h1>
      <!-- 題字・おもな画面・通知を1段に並べる -->
      <HeaderLinks :disconnected="api === 'error'" />
        <!-- いま進んでいるものと、終わった知らせ -->
      <NotificationBell />
    </div>
  </header>

  <main :class="`page-${tab}`">
    <!-- 取り込みの入力（読み込んだ動画と範囲）は、ほかの画面を見ている間も残しておく -->
    <StartStage v-show="tab === 'new'" />
    <ProjectsPage v-show="tab === 'projects'" />
    <!-- 打ち込み中のビートは、ほかのタブを見ている間も残しておく -->
    <BeatMaker v-show="tab === 'beats'" />
    <!-- 開いている作品のタイムラインとプレビューは、ほかのタブを見ている間も残しておく -->
    <ProjectPage v-show="tab === 'project'" />
    <AssetsPage v-if="tab === 'assets'" />
    <!-- 使い方は設定のページの中のタブ -->
    <SettingsPage v-if="currentLink(tab) === 'settings'" />
  </main>

  <AppFooter />
  <!-- 作った動画を大きく再生する。別の動画を開いたら、書きかけの名前や指示を持ち越さない -->
  <VideoDialog v-if="selectedVideo" :key="selectedVideo.id" :video="selectedVideo" @close="closeVideo" />
  <!-- ファイルを落としても、アプリから離れないようにする -->
  <FileDropHint />
  <!-- 削除したあとの「元に戻す」。どの画面でも同じ場所に出す -->
  <UndoNotice />
</template>
