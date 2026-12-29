<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import type { Localized } from '../modules/i18n.ts'

// 開いたときに書きかけを戻したことの知らせと、最初からにするボタン。書きかけを残す画面で使う。
// missing は、もう無かったので外したもの（素材など）の名前。edited は、続きを始めてから何か変えたか
const props = defineProps<{ resumed: boolean; missing?: Localized[]; edited: () => boolean; disabled?: boolean }>()
const emit = defineEmits<{ startOver: []; closeMissing: [] }>()
const { t } = useLocale()

// 続きに手を入れたあとなら、間違えて押しても消えないよう確かめる
function startOver() {
  if (props.edited() && !window.confirm(t({ en: 'Discard what you have here and start over?', ja: '今の内容を捨てて、最初からにしますか？' }))) return
  emit('startOver')
}
</script>

<template>
  <div v-if="resumed || missing?.length" class="draft-notice">
    <p v-if="resumed" class="note" role="status">
      <slot>{{ t({ en: 'Picking up where you left off.', ja: '前回の続きです' }) }}</slot>
      <button type="button" class="button-quiet inline" :disabled="disabled" @click="startOver">{{ t({ en: 'Start over', ja: '最初からにする' }) }}</button>
    </p>
    <p v-if="missing?.length" class="note" role="status">
      {{
        t({
          en: `Removed because they no longer exist: ${missing.map((name) => name.en).join(', ')}`,
          ja: `もう無いので外しました: ${missing.map((name) => name.ja).join('、')}`,
        })
      }}
      <button type="button" class="button-quiet inline" @click="emit('closeMissing')">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
    </p>
  </div>
</template>
