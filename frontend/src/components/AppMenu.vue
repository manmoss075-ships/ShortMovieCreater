<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMenu } from '../composables/useMenu.ts'
import type { Localized } from '../modules/i18n.ts'

// 右クリックと「その他」のメニュー。中には MenuItem を並べる。開いている間だけ v-if で出し、close で外す。
// ボタンから開くときは anchor に、右クリックのときは point に、出す場所を渡す
const props = withDefaults(
  defineProps<{
    label: Localized
    anchor?: HTMLElement | null
    point?: { x: number; y: number } | null
    // ボタンの左端・右端のどちらにそろえるか
    align?: 'start' | 'end'
  }>(),
  { anchor: null, point: null, align: 'start' },
)
const emit = defineEmits<{ close: [] }>()

const { t } = useLocale()

const menu = ref<HTMLElement | null>(null)
const { onKeydown } = useMenu(menu, { anchor: () => props.anchor, point: () => props.point, align: props.align }, () => emit('close'))
</script>

<template>
  <div ref="menu" class="menu" role="menu" popover="manual" :aria-label="t(label)" @keydown="onKeydown" @contextmenu.prevent>
    <slot />
  </div>
</template>
