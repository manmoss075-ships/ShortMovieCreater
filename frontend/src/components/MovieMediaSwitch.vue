<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import type { Localized } from '../modules/i18n.ts'

// Movie Editor の「動画・画像」の欄の、素材とできあがった動画の切り替え。
// 欄が低くてもカードが1段見えるよう、それぞれの一覧の見出しの代わりに、同じ行に置く
defineProps<{ selected: 'assets' | 'videos' }>()
const emit = defineEmits<{ choose: [list: 'assets' | 'videos'] }>()

const { t } = useLocale()

const LISTS: { id: 'assets' | 'videos'; label: Localized }[] = [
  { id: 'assets', label: { en: 'Assets', ja: '素材' } },
  { id: 'videos', label: { en: 'Finished videos', ja: 'できあがった動画' } },
]
</script>

<template>
  <span class="movie-media-switch" role="group" :aria-label="t({ en: 'What to add', ja: '足すもの' })">
    <button
      v-for="list in LISTS"
      :key="list.id"
      type="button"
      :class="['plain', { selected: selected === list.id }]"
      :aria-pressed="selected === list.id"
      @click="emit('choose', list.id)"
    >
      {{ t(list.label) }}
    </button>
  </span>
</template>
