<script setup lang="ts">
import { useFileDropGuard } from '../composables/useFileDrop.ts'
import { useLocale } from '../composables/useLocale.ts'

// ファイルを重ねている間、受け取れる画面の上に出す「ここにドロップ」。
// 受け取れない画面では何も出さず、ブラウザーがファイルを開くのだけを止める
const { dragging } = useFileDropGuard()
const { t } = useLocale()
</script>

<template>
  <div v-if="dragging" class="file-drop-hint" role="status">
    <strong>{{ t({ en: 'Drop here', ja: 'ここにドロップ' }) }}</strong>
  </div>
</template>
