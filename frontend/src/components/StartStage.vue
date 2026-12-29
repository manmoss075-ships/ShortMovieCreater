<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useFileDrop } from '../composables/useFileDrop.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import { useSavedScripts } from '../composables/useSavedScripts.ts'
import { ACCEPT } from '../modules/asset.ts'
import { formatDay, UNTITLED_PROJECT } from '../modules/project.ts'
import { SHOW_YOUTUBE_IMPORT } from '../modules/youtube.ts'
import type { YoutubeImportJob } from '../types/api.ts'
import AiStart from './AiStart.vue'
import AppIcon from './AppIcon.vue'
import ImportCard from './ImportCard.vue'
import MovedDrafts from './MovedDrafts.vue'
import ProjectCover from './ProjectCover.vue'
import RangePicker from './RangePicker.vue'
import YoutubeImport from './YoutubeImport.vue'

// 制作の始めの画面（最初に開く）。動画や写真が入るまで作品は作らない。下に、最近の作品を「続きから」として並べる
const { projects, loadError, reload } = useProjects()
const { creating, startError, uploading, choosing, panel, imports, startFromFiles, startFromImport } = useProjectStart()
const { reload: reloadScripts } = useSavedScripts()
const { tab, go, goProject } = useNavigation()
const { t } = useLocale()

// 「続きから」に出す数。取り込み中のものがあれば、その分を減らして1段に収める
const RECENT = 4
const recent = computed(() => projects.value.slice(0, Math.max(0, RECENT - imports.value.length)))

watch(
  tab,
  (next) => {
    if (next !== 'new') return
    void reload()
    void reloadScripts()
  },
  { immediate: true },
)

const status = computed(() => {
  if (uploading.value) {
    const { current, total } = uploading.value
    return t({ en: `Uploading… (${current} of ${total})`, ja: `アップロード中…（${total}個中${current}個目）` })
  }
  return creating.value ? t({ en: 'Loading…', ja: '読み込み中…' }) : t({ en: 'Drop videos or photos', ja: '動画や写真をドロップ' })
})

const fileInput = ref<HTMLInputElement | null>(null)

function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  void startFromFiles([...(input.files ?? [])])
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}

const { dragging } = useFileDrop(() => tab.value === 'new', (files) => void startFromFiles(files))

// 開いた欄にすぐ書けるようにする。閉じたら、開いたボタンに戻す
const root = ref<HTMLElement | null>(null)

async function show(next: 'youtube' | 'ai' | null) {
  const before = panel.value
  panel.value = next
  await nextTick()
  root.value?.querySelector<HTMLElement>(next ? `[data-panel='${next}'] input` : `[data-opens='${before}']`)?.focus()
}

function onImport(job: YoutubeImportJob) {
  startFromImport(job)
  // 取り込み中のカードを見せる
  panel.value = null
}
</script>

<template>
  <section ref="root" class="start-stage">
    <h2 class="visually-hidden">{{ t({ en: 'Create', ja: '制作' }) }}</h2>
    <MovedDrafts />
    <div :class="['start-drop', { dragging }]">
      <div v-show="panel === null" class="start-files">
        <span class="start-ring"><AppIcon name="image-plus" :size="32" /></span>
        <strong role="status">{{ status }}</strong>
        <input ref="fileInput" type="file" multiple hidden :accept="ACCEPT" @change="onFiles" />
        <div class="start-ways">
          <button type="button" class="button-primary" :disabled="creating" @click="fileInput?.click()">
            <AppIcon name="upload" />{{ t({ en: 'Choose files', ja: 'ファイルを選ぶ' }) }}
          </button>
          <button v-if="SHOW_YOUTUBE_IMPORT" type="button" class="button" data-opens="youtube" :disabled="creating" @click="show('youtube')">
            <AppIcon name="square-play" />YouTube
          </button>
          <button type="button" class="button" data-opens="ai" :disabled="creating" @click="show('ai')">
            <AppIcon name="sparkles" />{{ t({ en: 'AI script', ja: 'AIの台本' }) }}
          </button>
        </div>
      </div>
      <!-- 読み込んだ動画と範囲・書いた文は、閉じても残しておく -->
      <div v-show="panel !== null" class="start-panel">
        <button type="button" class="button-quiet" @click="show(null)"><AppIcon name="chevron-left" :size="16" />{{ t({ en: 'Back', ja: '戻る' }) }}</button>
        <div v-if="SHOW_YOUTUBE_IMPORT" v-show="panel === 'youtube'" data-panel="youtube" class="project-start">
          <h3>{{ t({ en: 'Import a YouTube video', ja: 'YouTubeの動画を取り込む' }) }}</h3>
          <div class="script-form"><YoutubeImport use="project" @started="onImport" /></div>
        </div>
        <AiStart v-show="panel === 'ai'" data-panel="ai" />
      </div>
      <p v-if="startError" class="error" role="alert">{{ t(startError) }}</p>
    </div>

    <p v-if="loadError" class="error" role="alert">
      {{ loadError }}
      <button type="button" class="button-quiet inline" @click="reload">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
    </p>
    <section v-if="recent.length > 0 || imports.length > 0" class="start-recent">
      <div class="start-recent-head">
        <h3>{{ t({ en: 'Pick up where you left off', ja: '続きから' }) }}</h3>
        <a class="button-quiet" href="#/projects" @click.prevent="go('projects')">{{ t({ en: 'See all', ja: 'すべて見る' }) }}<AppIcon name="chevron-right" :size="16" /></a>
      </div>
      <ul>
        <ImportCard v-for="job in imports" :key="job.id" :job="job" />
        <li v-for="project in recent" :key="project.id">
          <a :href="`#/projects/${project.id}`" @click.prevent="goProject(project.id)">
            <ProjectCover :key="project.cover?.url" :cover="project.cover" />
            <span class="start-recent-text">
              <strong>{{ project.title || t(UNTITLED_PROJECT) }}</strong>
              <small>{{ t(formatDay(project.updated_at)) }}</small>
            </span>
          </a>
        </li>
      </ul>
    </section>

    <!-- 長い動画の、使うところを選ぶ。やめたら、作品を作らずにこの画面へ戻る -->
    <RangePicker
      v-if="choosing"
      :key="choosing.id"
      :url="choosing.url"
      :title="choosing.title"
      :seconds="choosing.seconds"
      :initial="choosing.initial"
      :max-ranges="choosing.maxRanges"
      @close="choosing.done"
    />
  </section>
</template>
