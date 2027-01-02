<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import type { Localized } from '../modules/i18n.ts'
import AppIcon from './AppIcon.vue'

// 一覧を名前で探す欄。左端に虫眼鏡を重ね、打つとすぐ絞り込む。label は読み上げ用の名前
defineProps<{ label: Localized }>()
const query = defineModel<string>({ required: true })

const { t } = useLocale()

const input = ref<HTMLInputElement | null>(null)
defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <span class="search-field">
    <AppIcon name="search" :size="16" />
    <!-- フォームの中に置くこともあるので、Enter で送信しない -->
    <input
      ref="input"
      v-model="query"
      type="search"
      :placeholder="t({ en: 'Search by name', ja: '名前で探す' })"
      :aria-label="t(label)"
      @keydown.enter.prevent
    />
  </span>
</template>
