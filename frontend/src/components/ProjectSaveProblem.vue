<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'

// 自動で保存できないときの知らせ。理由と、やり直すボタンを出す
const { saveState, saveError, retrySave, discardAndReload } = useProjectEditor()
const { t } = useLocale()
</script>

<template>
  <p v-if="saveState === 'failed' || saveState === 'conflict'" class="error project-save-problem" role="alert">
    <template v-if="saveState === 'failed'">
      {{ t({ en: 'Not saved.', ja: '保存できていません。' }) }}
      <button type="button" class="button-quiet inline" @click="retrySave">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
    </template>
    <template v-else>
      {{ t({ en: 'Changed on another screen. Reloading discards the changes you made here.', ja: '別の画面で変更されています。読み込み直すと、ここでの変更は無くなります。' }) }}
      <button type="button" class="button-quiet inline" @click="discardAndReload">{{ t({ en: 'Reload', ja: '読み込み直す' }) }}</button>
    </template>
    <small v-if="saveError">{{ t(saveError) }}</small>
  </p>
</template>
