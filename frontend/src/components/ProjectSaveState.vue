<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import type { Localized } from '../modules/i18n.ts'
import AppIcon, { type IconName } from './AppIcon.vue'

// 開いている作品の、自動保存の状態。名前の横に、アイコンだけで出す。
// 保存できないときの理由とやり直すボタンは、プレビューの上の知らせに出す（ProjectSaveProblem.vue）
const { saveState } = useProjectEditor()
const { t } = useLocale()

const STATES: Record<string, { icon: IconName; label: Localized }> = {
  saved: { icon: 'cloud-check', label: { en: 'Saved automatically', ja: '自動で保存しました' } },
  saving: { icon: 'loader-circle', label: { en: 'Saving…', ja: '保存中…' } },
  failed: { icon: 'triangle-alert', label: { en: 'Not saved', ja: '保存できていません' } },
  conflict: { icon: 'triangle-alert', label: { en: 'Changed on another screen', ja: '別の画面で変更されています' } },
}
const shown = computed(() => (saveState.value ? STATES[saveState.value] : undefined))
</script>

<template>
  <p :class="['project-save-state', saveState]" role="status" :title="shown && t(shown.label)">
    <template v-if="shown"><AppIcon :name="shown.icon" :size="16" /><span class="visually-hidden">{{ t(shown.label) }}</span></template>
  </p>
</template>
