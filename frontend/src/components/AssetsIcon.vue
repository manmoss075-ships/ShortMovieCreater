<script setup lang="ts">
// 素材（写真）のアイコン。ヘッダーの素材のボタンと、Movie Editor の素材の一覧のボタンで使う
withDefaults(defineProps<{ size?: number }>(), { size: 20 })
</script>

<template>
  <svg viewBox="0 0 24 24" :width="size" :height="size" aria-hidden="true">
    <rect x="3.5" y="5" width="17" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.6" />
    <circle cx="9" cy="10" r="1.6" fill="none" stroke="currentColor" stroke-width="1.6" />
    <path d="M4 17l5-4.5 3.5 3 3-2.5L20 17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
  </svg>
</template>
