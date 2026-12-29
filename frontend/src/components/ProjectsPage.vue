<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useDraftMoves } from '../composables/useDraftMoves.ts'
import { useFileDrop } from '../composables/useFileDrop.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectActions } from '../composables/useProjectActions.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import { useSavedScripts } from '../composables/useSavedScripts.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { ACCEPT } from '../modules/asset.ts'
import { filterProjects, UNTITLED_PROJECT } from '../modules/project.ts'
import { SHOW_YOUTUBE_IMPORT } from '../modules/youtube.ts'
import AiStart from './AiStart.vue'
import AppIcon from './AppIcon.vue'
import ImportCard from './ImportCard.vue'
import MovedDrafts from './MovedDrafts.vue'
import ProjectCard from './ProjectCard.vue'
import VideoGrid from './VideoGrid.vue'
import YoutubeImport from './YoutubeImport.vue'

// 作品の一覧。上に新しい作品の始め方、下に作品を並べる
const { projects, loaded, loadError, reload } = useProjects()
const { videos, loadError: videosError, reload: reloadVideos, openVideo } = useVideoLibrary()
const { creating, startError, uploading, imports, startFromFiles, startFromImport } = useProjectStart()
const { error: actionError } = useProjectActions()
const { moveError, moveDrafts } = useDraftMoves()
const { reload: reloadScripts } = useSavedScripts()
const { tab } = useNavigation()
const { t } = useLocale()

// 開くたびに、最新の一覧にする。前に移せなかった編集があれば、もう一度移す
function onOpen() {
  void reload()
  void reloadVideos()
  void reloadScripts()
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

const query = ref('')
const shown = computed(() => filterProjects(projects.value, query.value, (project) => project.title || t(UNTITLED_PROJECT)))
// 作品になっていない動画。作品を消した動画も、ここから開けるようにする
const otherVideos = computed(() => {
  if (!loaded.value) return []
  const ids = new Set(projects.value.map((project) => project.id))
  return videos.value.filter((video) => video.project_id === null || !ids.has(video.project_id))
})

// ---- ファイルから始める。画面のどこに置いてもよい

const fileInput = ref<HTMLInputElement | null>(null)

function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  void startFromFiles([...(input.files ?? [])])
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}

const { dragging } = useFileDrop(() => tab.value === 'projects', (files) => void startFromFiles(files))

// ---- YouTube から始める

// YouTube の動画の範囲を決めている間は、ほかの入口を隠す
const choosingRange = ref(false)
</script>

<template>
  <section class="projects-page">
    <h2>{{ t({ en: 'Make a new video', ja: '新しい動画を作る' }) }}</h2>
    <div :class="['project-starts', { choosing: choosingRange }]">
      <div v-show="!choosingRange" :class="['project-drop', { dragging }]">
        <strong role="status">
          {{
            uploading
              ? t({ en: `Uploading… (${uploading.current} of ${uploading.total})`, ja: `アップロード中…（${uploading.total}個中${uploading.current}個目）` })
              : t({ en: 'Drop videos or photos here', ja: 'ここに動画や写真を置く' })
          }}
        </strong>
        <input ref="fileInput" type="file" multiple hidden :accept="ACCEPT" @change="onFiles" />
        <button type="button" class="button-primary" :disabled="creating" @click="fileInput?.click()">{{ t({ en: 'Choose files', ja: 'ファイルを選ぶ' }) }}</button>
      </div>
      <div class="project-other-starts">
        <div v-if="SHOW_YOUTUBE_IMPORT" class="project-start">
          <h3>{{ t({ en: 'Import a YouTube video', ja: 'YouTubeの動画を取り込む' }) }}</h3>
          <div class="script-form">
            <YoutubeImport use="project" @editing="choosingRange = $event" @started="startFromImport" />
          </div>
        </div>
        <AiStart v-show="!choosingRange" />
      </div>
    </div>
    <p v-if="startError" class="error" role="alert">{{ t(startError) }}</p>

    <div class="projects-head">
      <h2>{{ t({ en: 'Your projects', ja: '作った作品' }) }}</h2>
      <!-- 虫眼鏡を押しても入力できるように、label で囲む -->
      <label v-if="projects.length > 0" class="project-search">
        <AppIcon name="search" :size="16" />
        <input
          v-model="query"
          type="search"
          :placeholder="t({ en: 'Search by name', ja: '名前で探す' })"
          :aria-label="t({ en: 'Search projects by name', ja: '作品を名前で探す' })"
        />
      </label>
    </div>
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

    <p v-if="videosError" class="error" role="alert">{{ videosError }}</p>
    <section v-if="otherVideos.length > 0" class="projects-videos">
      <h2>{{ t({ en: 'Other finished videos', ja: 'そのほかの完成した動画' }) }}</h2>
      <VideoGrid :videos="otherVideos" @pick="openVideo($event.id)" />
    </section>
  </section>
</template>
