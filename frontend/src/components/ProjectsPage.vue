<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useDraftMoves } from '../composables/useDraftMoves.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectActions } from '../composables/useProjectActions.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import { useSavedScripts } from '../composables/useSavedScripts.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { ACCEPT } from '../modules/asset.ts'
import { filterProjects, UNTITLED_PROJECT } from '../modules/project.ts'
import { MAX_THEME_LENGTH } from '../modules/scriptDraft.ts'
import { SHOW_YOUTUBE_IMPORT } from '../modules/youtube.ts'
import type { YoutubeImportJob } from '../types/api.ts'
import MovedDrafts from './MovedDrafts.vue'
import ProjectCard from './ProjectCard.vue'
import SavedScriptList from './SavedScriptList.vue'
import VideoGrid from './VideoGrid.vue'
import YoutubeImport from './YoutubeImport.vue'

// はじめに開く画面。上に新しい作品の始め方、下に作品を並べる
const { projects, loaded, loadError, reload } = useProjects()
const { videos, loadError: videosError, reload: reloadVideos, openVideo } = useVideoLibrary()
const { creating, startError, uploading, imports, startFromFiles, startFromImport, dismissImport, startWithAi, startWithScript } = useProjectStart()
const { error: actionError } = useProjectActions()
const { moveError, moveDrafts } = useDraftMoves()
const { scripts, reload: reloadScripts } = useSavedScripts()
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

const dragging = ref(false)

function hasFiles(event: DragEvent): boolean {
  return tab.value === 'projects' && (event.dataTransfer?.types.includes('Files') ?? false)
}

function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return
  // 止めないと、落としたファイルをブラウザーが開いてしまう
  event.preventDefault()
  dragging.value = true
}

function onDragLeave(event: DragEvent) {
  // 画面の外に出たときだけ（中の要素の間を移ったときは relatedTarget がある）
  if (event.relatedTarget === null) dragging.value = false
}

function onDrop(event: DragEvent) {
  dragging.value = false
  if (!hasFiles(event)) return
  event.preventDefault()
  void startFromFiles([...(event.dataTransfer?.files ?? [])])
}

onMounted(() => {
  window.addEventListener('dragover', onDragOver)
  window.addEventListener('dragleave', onDragLeave)
  window.addEventListener('drop', onDrop)
})
onBeforeUnmount(() => {
  window.removeEventListener('dragover', onDragOver)
  window.removeEventListener('dragleave', onDragLeave)
  window.removeEventListener('drop', onDrop)
})

// ---- YouTube・AI から始める

// 取り込んでいる途中のものは、間違えて押しても止まらないよう確かめる
function onDismissImport(job: YoutubeImportJob) {
  const question = t({ en: 'Cancel this import?', ja: 'この取り込みをやめますか？' })
  if (job.status !== 'running' || window.confirm(question)) void dismissImport(job.id)
}

// YouTube の動画の範囲を決めている間は、ほかの入口を隠す
const choosingRange = ref(false)
const idea = ref('')
// 保存した台本の一覧を開いているか
const scriptsOpen = ref(false)

async function onAi() {
  const theme = idea.value.trim()
  if (theme && (await startWithAi(theme))) idea.value = ''
}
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
        <button type="button" class="primary-button" :disabled="creating" @click="fileInput?.click()">{{ t({ en: 'Choose files', ja: 'ファイルを選ぶ' }) }}</button>
      </div>
      <div class="project-other-starts">
        <div v-if="SHOW_YOUTUBE_IMPORT" class="project-start">
          <h3>{{ t({ en: 'Import a YouTube video', ja: 'YouTubeの動画を取り込む' }) }}</h3>
          <div class="script-form">
            <YoutubeImport use="project" @editing="choosingRange = $event" @started="startFromImport" />
          </div>
        </div>
        <form v-show="!choosingRange" class="project-start" @submit.prevent="onAi">
          <h3>
            <label for="project-idea">{{ t({ en: 'Make a video from an AI script', ja: 'AIの台本から動画を作る' }) }}</label>
            <small>{{ t({ en: 'Costs money', ja: '料金がかかります' }) }}</small>
          </h3>
          <div class="project-idea">
            <input id="project-idea" v-model="idea" type="text" :maxlength="MAX_THEME_LENGTH" required :placeholder="t({ en: 'What kind of video?', ja: 'どんな動画にしますか' })" />
            <button type="submit" class="quiet-button" :disabled="creating">{{ t({ en: 'Write a script', ja: '台本を作る' }) }}</button>
          </div>
          <template v-if="scripts.length > 0">
            <button type="button" class="link" :aria-expanded="scriptsOpen" @click="scriptsOpen = !scriptsOpen">
              {{ t({ en: `Use a saved script (${scripts.length})`, ja: `保存した台本を使う（${scripts.length}）` }) }}
            </button>
            <SavedScriptList v-if="scriptsOpen" :disabled="creating" @choose="startWithScript" />
          </template>
        </form>
      </div>
    </div>
    <p v-if="startError" class="error" role="alert">{{ t(startError) }}</p>

    <div class="projects-head">
      <h2>{{ t({ en: 'Your projects', ja: '作った作品' }) }}</h2>
      <!-- 虫眼鏡を押しても入力できるように、label で囲む -->
      <label v-if="projects.length > 0" class="project-search">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="1.8" />
          <path d="M15 15l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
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
      <button type="button" class="link" @click="moveDrafts">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
    </p>
    <MovedDrafts />
    <p v-if="loadError" class="error" role="alert">
      {{ loadError }}
      <button type="button" class="link" @click="onOpen">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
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
      <li v-for="job in imports" :key="job.id" class="project-card project-importing">
        <span class="project-cover">
          <span v-if="job.status === 'failed'" class="project-import-error" role="alert">{{ job.error }}</span>
          <span v-else class="progress" role="progressbar" :aria-label="t({ en: 'Importing from YouTube', ja: 'YouTubeから取り込み中' })" />
        </span>
        <span class="project-card-text">
          <strong :title="job.title">{{ job.title }}</strong>
          <small>{{ job.status === 'failed' ? t({ en: 'Import failed', ja: '取り込めませんでした' }) : t({ en: 'Importing', ja: '取り込み中' }) }}</small>
        </span>
        <button type="button" class="link" @click="onDismissImport(job)">
          {{ job.status === 'failed' ? t({ en: 'Close', ja: '閉じる' }) : t({ en: 'Cancel', ja: 'やめる' }) }}
        </button>
      </li>
      <ProjectCard v-for="project in shown" :key="project.id" :project="project" />
    </ul>

    <p v-if="videosError" class="error" role="alert">{{ videosError }}</p>
    <section v-if="otherVideos.length > 0" class="projects-videos">
      <h2>{{ t({ en: 'Other finished videos', ja: 'そのほかの完成した動画' }) }}</h2>
      <VideoGrid :videos="otherVideos" @pick="openVideo($event.id)" />
    </section>
  </section>
</template>
