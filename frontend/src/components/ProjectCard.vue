<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectActions } from '../composables/useProjectActions.ts'
import { formatDay, MAX_PROJECT_TITLE_LENGTH, projectStatus, UNTITLED_PROJECT } from '../modules/project.ts'
import type { ProjectSummary } from '../types/api.ts'
import ProjectCover from './ProjectCover.vue'

// 作品の一覧のカード。押すと開き、「…」のメニューから、複製・動画の保存・名前の変更・削除ができる
const props = defineProps<{ project: ProjectSummary }>()

const { goProject } = useNavigation()
const { rename, copy, remove } = useProjectActions()
const { t } = useLocale()

const name = computed(() => props.project.title || t(UNTITLED_PROJECT))
// 書き出したあとに変えたものは、気づけるように日付を付けずに目立たせる
const meta = computed(() => {
  const status = t(projectStatus(props.project))
  return props.project.changed ? status : `${status}${t({ en: ' · ', ja: '・' })}${t(formatDay(props.project.updated_at))}`
})
// 最後に書き出した動画
const latest = computed(() => props.project.exports[0] ?? null)

// ---- メニュー

const root = ref<HTMLElement | null>(null)
const menuButton = ref<HTMLButtonElement | null>(null)
const opened = ref(false)
const busy = ref(false)

function onOutside(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) opened.value = false
}

function onEscape() {
  if (!opened.value) return
  opened.value = false
  menuButton.value?.focus()
}

onMounted(() => document.addEventListener('pointerdown', onOutside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside))

async function choose(action: () => Promise<unknown>) {
  opened.value = false
  busy.value = true
  await action()
  busy.value = false
}

// ---- 名前を変える

const renaming = ref(false)
const newTitle = ref('')
const saving = ref(false)
const input = ref<HTMLInputElement | null>(null)

async function startRename() {
  opened.value = false
  newTitle.value = props.project.title
  renaming.value = true
  await nextTick()
  input.value?.select()
}

async function closeRename() {
  renaming.value = false
  await nextTick()
  menuButton.value?.focus()
}

// 保存できなければ、直してやり直せるよう入力欄を開いたままにする
async function saveTitle() {
  if (saving.value) return
  const title = newTitle.value.trim()
  if (title !== props.project.title) {
    saving.value = true
    const ok = await rename(props.project.id, title)
    saving.value = false
    if (!ok) return
  }
  await closeRename()
}

// Enter で保存し、Esc でやめる。日本語の変換中の Enter・Esc では何もしない（229 は、Safari で変換を確定した Enter）
function onRenameKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter') void saveTitle()
  else if (event.key === 'Escape' && !saving.value) void closeRename()
}
</script>

<template>
  <li ref="root" class="project-card" @keydown.esc="onEscape">
    <a :href="`#/projects/${project.id}`" class="project-card-open" @click.prevent="goProject(project.id)">
      <ProjectCover :key="project.cover?.url" :cover="project.cover" />
      <span class="project-card-text">
        <strong v-if="!renaming" :title="name">{{ name }}</strong>
        <small v-if="!renaming" :class="{ changed: project.changed }">{{ meta }}</small>
      </span>
    </a>

    <div v-if="renaming" class="project-card-rename">
      <input
        ref="input"
        v-model="newTitle"
        type="text"
        :maxlength="MAX_PROJECT_TITLE_LENGTH"
        :placeholder="t(UNTITLED_PROJECT)"
        :readonly="saving"
        :aria-label="t({ en: 'Project name', ja: '作品の名前' })"
        @keydown="onRenameKey"
      />
      <!-- Enter を押しにくいスマートフォンのために、ボタンでも保存・やめるができるようにする -->
      <button type="button" class="button" :disabled="saving" @click="saveTitle">{{ t({ en: 'Save', ja: '保存' }) }}</button>
      <button type="button" class="button" :disabled="saving" @click="closeRename">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
    </div>
    <button
      v-else
      ref="menuButton"
      type="button"
      class="button-icon project-card-more"
      :disabled="busy"
      :aria-label="t({ en: `Actions for ${name}`, ja: `${name}への操作` })"
      :aria-expanded="opened"
      @click="opened = !opened"
    >
      <span aria-hidden="true">⋯</span>
    </button>

    <div v-if="opened" class="project-card-menu">
      <button type="button" class="primary" @click="goProject(project.id)">{{ t({ en: 'Open and edit', ja: '開いて直す' }) }}</button>
      <button type="button" @click="choose(() => copy(project.id))">{{ t({ en: 'Duplicate as a new version', ja: '複製して別の版を作る' }) }}</button>
      <!-- 最後に書き出したもの -->
      <a v-if="latest" :href="`/api/videos/${latest}/file`" download @click="opened = false">{{ t({ en: 'Save the video', ja: '動画を保存する' }) }}</a>
      <button v-else type="button" disabled>
        {{ t({ en: 'Save the video', ja: '動画を保存する' }) }}
        <small>{{ t({ en: 'Not exported yet', ja: 'まだ書き出していません' }) }}</small>
      </button>
      <button type="button" @click="startRename">{{ t({ en: 'Rename', ja: '名前を変える' }) }}</button>
      <button type="button" class="danger" @click="choose(() => remove(project))">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
    </div>
  </li>
</template>
