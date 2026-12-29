<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useDraftMoves } from '../composables/useDraftMoves.ts'
import { useFileDrop } from '../composables/useFileDrop.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { NOT_SAVED, useProjectActions } from '../composables/useProjectActions.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { searchKey } from '../modules/asset.ts'
import { filterProjects, UNTITLED_PROJECT } from '../modules/project.ts'
import { videoName } from '../modules/video.ts'
import AppIcon from './AppIcon.vue'
import ImportCard from './ImportCard.vue'
import MovedDrafts from './MovedDrafts.vue'
import ProjectCard from './ProjectCard.vue'
import VideoGrid from './VideoGrid.vue'

// 作った作品と、書き出した動画の一覧。探して開くだけの画面で、新しい作品は「制作」で作る
const { projects, loaded, loadError, reload } = useProjects()
const { videos, loaded: videosLoaded, loadError: videosError, reload: reloadVideos, openVideo } = useVideoLibrary()
const { startError, imports, startFromFiles } = useProjectStart()
const { startNew } = useProjectEditor()
const { error: actionError } = useProjectActions()
const { moveError, moveDrafts } = useDraftMoves()
const { tab } = useNavigation()
const { t } = useLocale()

// 開くたびに、最新の一覧にする。前に移せなかった編集があれば、もう一度移す
function onOpen() {
  void reload()
  void reloadVideos()
  void moveDrafts()
}
watch(
  tab,
  (next) => {
    if (next === 'projects') onOpen()
  },
  { immediate: true },
)
// 動画ができた・消したら、書き出しの状態も変わる
watch(() => videos.value.map((video) => video.id).join(), () => void reload())

// ---- 一覧

// 作品と、書き出した動画のどちらを並べるか
const view = ref<'projects' | 'videos'>('projects')
const query = ref('')
const shown = computed(() => filterProjects(projects.value, query.value, (project) => project.title || t(UNTITLED_PROJECT)))
// 書き出した動画と、AIで作った動画。作品を消したあとの動画も、ここから開ける
const shownVideos = computed(() => {
  const key = searchKey(query.value)
  return videos.value.filter((video) => searchKey(videoName(video)).includes(key))
})

// ---- 新しい作品

// 画面に置いたファイルは、制作の画面に移って新しい作品にする
useFileDrop(() => tab.value === 'projects', (files) => void startFromFiles(files))

// 編集中の作品を保存している途中か
const leaving = ref(false)

async function onNew() {
  if (leaving.value) return
  leaving.value = true
  actionError.value = null
  if (!(await startNew())) actionError.value = NOT_SAVED
  leaving.value = false
}
</script>

<template>
  <section class="projects-page">
    <h2 class="visually-hidden">{{ t({ en: 'Projects', ja: '作品' }) }}</h2>
    <div class="projects-head">
      <div class="segments" role="group" :aria-label="t({ en: 'What to show', ja: '並べるもの' })">
        <button type="button" :aria-pressed="view === 'projects'" @click="view = 'projects'">{{ t({ en: 'Projects', ja: '作品' }) }}</button>
        <button type="button" :aria-pressed="view === 'videos'" @click="view = 'videos'">{{ t({ en: 'Exported videos', ja: '書き出した動画' }) }}</button>
      </div>
      <!-- 虫眼鏡を押しても入力できるように、label で囲む -->
      <label class="project-search">
        <AppIcon name="search" :size="16" />
        <input v-model="query" type="search" :placeholder="t({ en: 'Search by name', ja: '名前で探す' })" :aria-label="t({ en: 'Search by name', ja: '名前で探す' })" />
      </label>
      <button type="button" class="button-primary" :disabled="leaving" @click="onNew"><AppIcon name="plus" />{{ t({ en: 'New project', ja: '新しく作る' }) }}</button>
    </div>
    <p v-if="startError" class="error" role="alert">{{ t(startError) }}</p>
    <p v-if="moveError" class="error" role="alert">
      {{ t({ en: 'Your earlier edit in this browser could not be turned into a project. It is still kept.', ja: 'このブラウザーに残っている前の編集を、作品に移せませんでした。編集は残っています。' }) }}
      {{ t(moveError) }}
      <button type="button" class="button-quiet inline" @click="moveDrafts">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
    </p>
    <MovedDrafts />
    <p v-if="loadError" class="error" role="alert">
      {{ loadError }}
      <button type="button" class="button-quiet inline" @click="onOpen">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
    </p>
    <p v-if="actionError" class="error" role="alert">{{ t(actionError) }}</p>

    <template v-if="view === 'projects'">
      <p v-if="loaded && projects.length === 0 && imports.length === 0" class="placeholder">
        {{ t({ en: 'Projects you make appear here', ja: '作った作品がここに並びます' }) }}
      </p>
      <p v-else-if="projects.length > 0 && shown.length === 0" class="placeholder">
        {{ t({ en: 'No projects with that name', ja: 'この名前の作品はありません' }) }}
      </p>
      <ul class="project-grid">
        <!-- 取り込み終わると作品になる -->
        <ImportCard v-for="job in imports" :key="job.id" :job="job" />
        <ProjectCard v-for="project in shown" :key="project.id" :project="project" />
      </ul>
    </template>
    <template v-else>
      <p v-if="videosError" class="error" role="alert">{{ videosError }}</p>
      <p v-else-if="videosLoaded && videos.length === 0" class="placeholder">
        {{ t({ en: 'Videos you export appear here', ja: '書き出した動画がここに並びます' }) }}
      </p>
      <p v-else-if="videos.length > 0 && shownVideos.length === 0" class="placeholder">
        {{ t({ en: 'No videos with that name', ja: 'この名前の動画はありません' }) }}
      </p>
      <VideoGrid :videos="shownVideos" @pick="openVideo($event.id)" />
    </template>
  </section>
</template>
