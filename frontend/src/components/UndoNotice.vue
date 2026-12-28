<script setup lang="ts">
import { ref, watch } from 'vue'
import { useBottomBarHeight } from '../composables/useBottomBarHeight.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useUndoNotice } from '../composables/useUndoNotice.ts'

// 「〇〇を削除しました」と「元に戻す」の知らせ。App.vue に1つだけ置き、どの画面で消してもここに出す。
// 画面の下に貼り付いた帯があれば、その上に出す
const { notice, undo, hold } = useUndoNotice()
const { t } = useLocale()

const barHeight = useBottomBarHeight(() => notice.value !== null)
const button = ref<HTMLButtonElement | null>(null)

// キーボードで消したときは、押したボタンが無くなっているので、「元に戻す」へ移る
watch(
  () => notice.value?.id,
  () => {
    if (notice.value?.byKeyboard) button.value?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)

// 指で触れたときは、離れたことが伝わらないブラウザーがあるので、マウスなどだけで時計を止める
function onPointer(event: PointerEvent, on: boolean) {
  if (event.pointerType !== 'touch') hold('pointer', on)
}
</script>

<template>
  <!-- 読み上げにも伝わるよう、枠は知らせが無いときも置いておく -->
  <div role="status">
    <div
      v-if="notice"
      :key="notice.id"
      class="undo-notice"
      :style="{ '--undo-notice-bar': `${barHeight}px` }"
      @pointerenter="onPointer($event, true)"
      @pointerleave="onPointer($event, false)"
      @focusin="hold('focus', true)"
      @focusout="hold('focus', false)"
    >
      <div class="undo-notice-text">
        <p>{{ t(notice.message) }}</p>
        <p v-if="notice.failure" class="error">{{ t(notice.failure) }}</p>
      </div>
      <!-- 戻している間も、キーボードの位置が外れないよう disabled にはしない -->
      <button ref="button" type="button" class="quiet-button" :aria-disabled="notice.undoing" @click="undo">
        {{ notice.undoing ? t({ en: 'Undoing…', ja: '戻しています…' }) : t({ en: 'Undo', ja: '元に戻す' }) }}
      </button>
    </div>
  </div>
</template>
