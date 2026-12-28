<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useSeen } from '../composables/useSeen.ts'
import { formatDuration } from '../modules/video.ts'
import type { Video } from '../types/api.ts'

// 作った動画の、止まった絵。右下に再生時間を重ねる。
// 何十本も並べるので、画面に見えるまで動画を読み込まない（長さは API から受け取るので、読み込む前から出せる）
defineProps<{ video: Video }>()

const { t } = useLocale()
const root = ref<HTMLElement | null>(null)
const seen = useSeen(root)
</script>

<template>
  <span ref="root" class="video-thumb">
    <video v-if="seen" :src="`${video.url}#t=0.1`" muted playsinline preload="metadata" />
    <span
      class="video-duration"
      :aria-label="
        t({ en: `Duration ${formatDuration(video.duration_seconds)}`, ja: `再生時間 ${formatDuration(video.duration_seconds)}` })
      "
      >{{ formatDuration(video.duration_seconds) }}</span
    >
  </span>
</template>
