<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { formatSavedAt } from '../modules/asset.ts'
import { VIDEO_KIND_LABELS, videoName } from '../modules/video.ts'
import type { Video } from '../types/api.ts'
import SavedVideoThumbnail from './SavedVideoThumbnail.vue'

// 作った動画のカードの並び。カードを押すと pick を出す。縦の動画がほとんどなので、縦長の枠に収めて並べる
defineProps<{ videos: Video[] }>()
const emit = defineEmits<{ pick: [video: Video] }>()

const { t } = useLocale()

// 種類と日付。名前が無い動画は日付を名前の代わりに出しているので、くり返さない
function meta(video: Video): string {
  const kind = t(VIDEO_KIND_LABELS[video.kind])
  return video.title ? `${kind}${t({ en: ' · ', ja: '・' })}${formatSavedAt(video.created_at)}` : kind
}
</script>

<template>
  <ul class="video-grid">
    <li v-for="video in videos" :key="video.id">
      <button type="button" @click="emit('pick', video)">
        <SavedVideoThumbnail :video="video" />
        <span class="video-grid-name" :title="videoName(video)">{{ videoName(video) }}</span>
        <small>{{ meta(video) }}</small>
      </button>
    </li>
  </ul>
</template>
