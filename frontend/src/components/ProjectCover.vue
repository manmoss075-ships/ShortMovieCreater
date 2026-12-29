<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSeen } from '../composables/useSeen.ts'
import type { ProjectCover as Cover } from '../types/api.ts'
import AppIcon from './AppIcon.vue'

// 作品のカードの絵。素材か動画の、使い始めのコマを見せる。たくさん並べるので、見えてから読み込む
const props = defineProps<{ cover: Cover | null }>()

const root = ref<HTMLElement | null>(null)
const seen = useSeen(root)

// 素材が動画か画像かは保存していないので、まず動画として読み、読めなければ画像として読む。
// どちらでもなければ（素材が消されたなど）、場面の無い作品と同じくアイコンを出す
const shownAs = ref<'video' | 'image' | null>('video')
// 見せる絵が無い
const empty = computed(() => !props.cover || shownAs.value === null)
// 縦の絵は枠いっぱいに、横の絵は全体を収めて見せる
const portrait = ref(false)
// 頭ちょうどのコマは真っ暗なことがあるので、少しだけ後ろを見せる
const videoUrl = computed(() => (props.cover ? `${props.cover.url}#t=${Math.max(0.1, props.cover.at_seconds)}` : ''))

function onVideo(event: Event) {
  const { videoWidth, videoHeight } = event.target as HTMLVideoElement
  portrait.value = videoHeight > videoWidth
}

function onImage(event: Event) {
  const { naturalWidth, naturalHeight } = event.target as HTMLImageElement
  portrait.value = naturalHeight > naturalWidth
}
</script>

<template>
  <span ref="root" :class="['project-cover', { portrait, empty }]">
    <AppIcon v-if="empty" name="film" />
    <template v-else-if="seen && cover">
      <video v-if="shownAs === 'video'" :src="videoUrl" muted playsinline preload="metadata" @loadedmetadata="onVideo" @error="shownAs = 'image'" />
      <img v-else-if="shownAs === 'image'" :src="cover.url" alt="" @load="onImage" @error="shownAs = null" />
    </template>
  </span>
</template>
