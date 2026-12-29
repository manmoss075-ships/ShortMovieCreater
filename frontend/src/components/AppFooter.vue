<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { usePageOverflow } from '../composables/usePageOverflow.ts'

const { t } = useLocale()

const footer = ref<HTMLElement | null>(null)
const overflows = usePageOverflow(footer)

function toTop() {
  window.scrollTo({ top: 0 })
}
</script>

<template>
  <!-- 画面の下に固定せず、ページのいちばん下までスクロールしたときに出る。スクロールが要らない画面では出さない。
       画面の行き先はヘッダーにあるので、ロゴと先頭へ戻るボタンだけを置く -->
  <footer v-show="overflows" ref="footer" class="app-footer">
    <div class="footer-inner">
      <p class="footer-name">ShortMovieCreater</p>

      <button type="button" class="button-quiet footer-top" @click="toTop">
        {{ t({ en: 'Back to top', ja: 'ページの先頭へ' }) }}
      </button>
    </div>
  </footer>
</template>
