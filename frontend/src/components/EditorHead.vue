<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectExport } from '../composables/useProjectExport.ts'
import { MAX_PROJECT_TITLE_LENGTH, UNTITLED_PROJECT } from '../modules/project.ts'
import ProjectSaveState from './ProjectSaveState.vue'

// 編集の画面の上段。一覧へ戻る・名前（押して変える）・自動保存の状態・元に戻す・向き・書き出す
defineProps<{ canMake: boolean }>()
const emit = defineEmits<{ make: [] }>()

const { title, orientation, selectedKey, problem, canUndo, canRedo, undo, redo, select } = useMovieEditor()
const { panelOpen: exportOpen, exporting, justFinished, failure } = useProjectExport()
const { go } = useNavigation()
const { t } = useLocale()

const editing = ref(false)
const field = ref<HTMLInputElement | null>(null)
const titleButton = ref<HTMLButtonElement | null>(null)

async function editTitle() {
  editing.value = true
  await nextTick()
  field.value?.focus()
  field.value?.select()
}

async function onTitleKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key !== 'Enter' && event.key !== 'Escape') return
  event.preventDefault()
  editing.value = false
  await nextTick()
  titleButton.value?.focus()
}

// 書き出しの欄が隠れている間（何かを選んでいるか、閉じている）は、進み具合や結果へのリンクを出す
const exportHidden = computed(() => (exporting.value || justFinished.value || failure.value !== null) && (!exportOpen.value || selectedKey.value !== null))

function showExport() {
  select(null)
  exportOpen.value = true
}
</script>

<template>
  <header class="editor-head">
    <a class="button-quiet" href="#/projects" @click.prevent="go('projects')">{{ t({ en: '‹ Projects', ja: '‹ 作品' }) }}</a>
    <input
      v-if="editing"
      ref="field"
      v-model="title"
      class="editor-title-field"
      type="text"
      :maxlength="MAX_PROJECT_TITLE_LENGTH"
      :placeholder="t(UNTITLED_PROJECT)"
      :aria-label="t({ en: 'Name', ja: '名前' })"
      @keydown="onTitleKey"
      @blur="editing = false"
    />
    <h1 v-else>
      <button ref="titleButton" type="button" :title="t({ en: 'Press to rename', ja: '押すと名前を変えられます' })" @click="editTitle">
        {{ title.trim() || t(UNTITLED_PROJECT) }}
      </button>
    </h1>
    <ProjectSaveState />
    <span class="editor-head-gap" />
    <button v-if="exportHidden" type="button" class="button-quiet" @click="showExport">
      {{ exporting ? t({ en: 'See progress', ja: '進み具合を見る' }) : t({ en: 'See the export', ja: '書き出しを見る' }) }}
    </button>
    <button type="button" class="button-icon" :title="t({ en: 'Undo (⌘Z / Ctrl+Z)', ja: '元に戻す（⌘Z / Ctrl+Z）' })" :aria-label="t({ en: 'Undo', ja: '元に戻す' })" :disabled="!canUndo" @click="undo">
      <span aria-hidden="true">↶</span>
    </button>
    <button type="button" class="button-icon" :title="t({ en: 'Redo (⇧⌘Z / Ctrl+Y)', ja: 'やり直す（⇧⌘Z / Ctrl+Y）' })" :aria-label="t({ en: 'Redo', ja: 'やり直す' })" :disabled="!canRedo" @click="redo">
      <span aria-hidden="true">↷</span>
    </button>
    <button
      type="button"
      :class="['button', 'editor-orientation', orientation]"
      :title="orientation === 'vertical' ? t({ en: 'Vertical (9:16). Press for horizontal', ja: '縦（9:16）。押すと横にします' }) : t({ en: 'Horizontal (16:9). Press for vertical', ja: '横（16:9）。押すと縦にします' })"
      @click="orientation = orientation === 'vertical' ? 'horizontal' : 'vertical'"
    >
      {{ orientation === 'vertical' ? t({ en: 'Vertical', ja: '縦' }) : t({ en: 'Horizontal', ja: '横' }) }}
    </button>
    <button type="button" class="button-primary editor-export" :disabled="!canMake" :aria-busy="exporting" :title="problem && !exporting ? t(problem) : undefined" @click="emit('make')">
      {{ exporting ? t({ en: 'Exporting…', ja: '書き出し中…' }) : t({ en: 'Export', ja: '書き出す' }) }}
    </button>
  </header>
</template>
