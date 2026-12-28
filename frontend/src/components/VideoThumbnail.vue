<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { formatDuration } from '../modules/video.ts'

// 一覧に並べる、止まった動画の絵。右下に再生時間を重ねる。
// 素材は長さを API から受け取らないので、読み込んだ動画の情報から長さを取る
defineProps<{ src: string }>()

const { t } = useLocale()
const duration = ref('')

function onLoaded(event: Event) {
  duration.value = formatDuration((event.target as HTMLVideoElement).duration)
}
</script>

<template>
  <span class="video-thumb">
    <video :src="`${src}#t=0.1`" muted playsinline preload="metadata" @loadedmetadata="onLoaded" />
    <span v-if="duration" class="video-duration" :aria-label="t({ en: `Duration ${duration}`, ja: `再生時間 ${duration}` })">{{ duration }}</span>
  </span>
</template>
