<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectActions } from '../composables/useProjectActions.ts'
import { formatDay, MAX_PROJECT_TITLE_LENGTH, projectStatus, UNTITLED_PROJECT } from '../modules/project.ts'
import type { ProjectSummary } from '../types/api.ts'
import AppMenu from './AppMenu.vue'
import IconButton from './IconButton.vue'
import MenuItem from './MenuItem.vue'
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

const menuButton = ref<InstanceType<typeof IconButton> | null>(null)
const opened = ref(false)
const busy = ref(false)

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
  input.value?.focus()
  input.value?.select()
}

async function closeRename() {
  renaming.value = false
  await nextTick()
  menuButton.value?.element?.focus()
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
  <li class="project-card">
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
    <IconButton
      v-else
      ref="menuButton"
      class="project-card-more"
      icon="ellipsis"
      :label="{ en: `Actions for ${name}`, ja: `${name}への操作` }"
      :disabled="busy"
      aria-haspopup="menu"
      :aria-expanded="opened"
      @click="opened = !opened"
    />

    <AppMenu v-if="opened" :label="{ en: `Actions for ${name}`, ja: `${name}への操作` }" :anchor="menuButton?.element" align="end" @close="opened = false">
      <MenuItem icon="pencil" :label="{ en: 'Open and edit', ja: '開いて直す' }" @click="goProject(project.id)" />
      <MenuItem icon="copy" :label="{ en: 'Duplicate as a new version', ja: '複製して別の版を作る' }" @click="choose(() => copy(project.id))" />
      <!-- 最後に書き出したもの -->
      <MenuItem v-if="latest" icon="download" :label="{ en: 'Save the video', ja: '動画を保存する' }" :href="`/api/videos/${latest}/file`" download @click="opened = false" />
      <MenuItem v-else icon="download" :label="{ en: 'Save the video', ja: '動画を保存する' }" :note="{ en: 'Not exported yet', ja: 'まだ書き出していません' }" disabled />
      <MenuItem icon="text-cursor-input" :label="{ en: 'Rename', ja: '名前を変える' }" @click="startRename" />
      <hr />
      <MenuItem icon="trash-2" danger :label="{ en: 'Delete', ja: '消す' }" @click="choose(() => remove(project))" />
    </AppMenu>
  </li>
</template>
