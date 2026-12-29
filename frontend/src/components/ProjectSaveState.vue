<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'

// 開いている作品の、自動保存の状態。名前の横に出す
const { saveState, saveError, retrySave, discardAndReload } = useProjectEditor()
const { t } = useLocale()
</script>

<template>
  <p :class="['project-save-state', saveState]" role="status">
    <template v-if="saveState === 'saved'">{{ t({ en: 'Saved automatically', ja: '自動で保存しました' }) }}</template>
    <template v-else-if="saveState === 'saving'">{{ t({ en: 'Saving…', ja: '保存中…' }) }}</template>
    <template v-else-if="saveState === 'failed'">
      {{ t({ en: 'Not saved.', ja: '保存できていません。' }) }}
      <button type="button" class="button-quiet inline" @click="retrySave">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
    </template>
    <template v-else-if="saveState === 'conflict'">
      <span :title="t({ en: 'Reloading discards the changes you made here.', ja: '読み込み直すと、ここでの変更は無くなります。' })">{{
        t({ en: 'Changed on another screen.', ja: '別の画面で変更されています。' })
      }}</span>
      <button type="button" class="button-quiet inline" @click="discardAndReload">{{ t({ en: 'Reload', ja: '読み込み直す' }) }}</button>
    </template>
    <small v-if="saveError">{{ t(saveError) }}</small>
  </p>
</template>
