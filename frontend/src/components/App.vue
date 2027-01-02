<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useDraftMoves } from '../composables/useDraftMoves.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import AppHeader from './AppHeader.vue'
import AssetsPage from './AssetsPage.vue'
import BeatMaker from './BeatMaker.vue'
import FileDropHint from './FileDropHint.vue'
import GuidePage from './GuidePage.vue'
import ProjectPage from './ProjectPage.vue'
import ProjectsPage from './ProjectsPage.vue'
import SettingsPage from './SettingsPage.vue'
import StartStage from './StartStage.vue'
import UndoNotice from './UndoNotice.vue'
import VideoDialog from './VideoDialog.vue'

const { check } = useApiHealth()
const { refresh } = useJobs()
const { tab, projectId } = useNavigation()
const { loadPreference } = useLocale()
const { moveDrafts } = useDraftMoves()
const { reload: reloadProjects } = useProjects()
const { selected: selectedVideo, closeVideo } = useVideoLibrary()

// 大きく再生している動画は、ほかの画面に移ったら閉じる
watch([tab, projectId], closeVideo)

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
  <AppHeader />

  <main :class="`page-${tab}`">
    <!-- 取り込みの入力（読み込んだ動画と範囲）は、ほかの画面を見ている間も残しておく -->
    <StartStage v-show="tab === 'new'" />
    <ProjectsPage v-show="tab === 'projects'" />
    <!-- 打ち込み中のビートは、ほかのタブを見ている間も残しておく -->
    <BeatMaker v-show="tab === 'beats'" />
    <!-- 開いている作品のタイムラインとプレビューは、ほかのタブを見ている間も残しておく -->
    <ProjectPage v-show="tab === 'project'" />
    <AssetsPage v-if="tab === 'assets'" />
    <GuidePage v-if="tab === 'guide'" />
    <SettingsPage v-if="tab === 'settings'" />
  </main>

  <!-- 作った動画を大きく再生する。別の動画を開いたら、書きかけの名前や指示を持ち越さない -->
  <VideoDialog v-if="selectedVideo" :key="selectedVideo.id" :video="selectedVideo" @close="closeVideo" />
  <!-- ファイルを落としても、アプリから離れないようにする -->
  <FileDropHint />
  <!-- 削除したあとの「元に戻す」。どの画面でも同じ場所に出す -->
  <UndoNotice />
</template>
