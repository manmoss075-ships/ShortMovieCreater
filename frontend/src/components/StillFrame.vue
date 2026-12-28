<script setup lang="ts">
import { useStillFrame } from '../composables/useVideoFrames.ts'

// 動画の seconds 秒目のコマを、止まった絵で出す。hold の間（位置をドラッグしている間）は取り直さない
const props = defineProps<{ url: string; seconds: number; hold?: boolean }>()

const picture = useStillFrame(() => ({ url: props.url, seconds: props.seconds, rank: 0, hold: props.hold ?? false }))
</script>

<template>
  <span class="still-frame" aria-hidden="true" :style="{ backgroundImage: picture ? `url(${picture})` : undefined }" />
</template>
