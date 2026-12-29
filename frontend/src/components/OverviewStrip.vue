<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { formatClock, videoStarts } from '../modules/movie.ts'
import AppIcon from './AppIcon.vue'
import FilmStrip from './FilmStrip.vue'

// 下の、作品全体の帯。場面を時間どおりの幅で並べ、押す・引きずると、そこへ再生位置を動かす
const HEIGHT = 56

const { videoClips, missingUrls, playhead, total, seek } = useMovieEditor()
const { t } = useLocale()

const strip = ref<HTMLElement | null>(null)
const width = ref(0)
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(([entry]) => (width.value = entry?.contentRect.width ?? 0))
  if (strip.value) observer.observe(strip.value)
})
onBeforeUnmount(() => observer?.disconnect())

const pxPerSecond = computed(() => (total.value > 0 ? width.value / total.value : 0))
const scenes = computed(() => {
  const starts = videoStarts(videoClips.value)
  return videoClips.value.map((clip, index) => ({ clip, left: (starts[index] ?? 0) * pxPerSecond.value, width: clip.seconds * pxPerSecond.value }))
})
const position = computed(() => Math.min(playhead.value, total.value) * pxPerSecond.value)

let pointer: number | null = null

function seekTo(event: PointerEvent) {
  const left = strip.value?.getBoundingClientRect().left ?? 0
  if (pxPerSecond.value > 0) seek(Math.min(Math.max((event.clientX - left) / pxPerSecond.value, 0), total.value))
}

function onDown(event: PointerEvent) {
  if (event.button !== 0) return
  pointer = event.pointerId
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  seekTo(event)
}

function onMove(event: PointerEvent) {
  if (event.pointerId === pointer) seekTo(event)
}

function onUp() {
  pointer = null
}
</script>

<template>
  <!-- ←→ で動かすのは、画面全体のキー（MoviePage）が受け持つ -->
  <div
    ref="strip"
    class="overview-strip"
    role="slider"
    tabindex="0"
    :aria-label="t({ en: 'Playback position', ja: '再生位置' })"
    aria-valuemin="0"
    :aria-valuemax="total"
    :aria-valuenow="Math.min(playhead, total)"
    :aria-valuetext="formatClock(playhead)"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
  >
    <span
      v-for="{ clip, left, width: sceneWidth } in scenes"
      :key="clip.key"
      :class="['overview-scene', { missing: missingUrls.has(clip.source.url) }]"
      :style="{ left: `${left}px`, width: `${Math.max(sceneWidth - 2, 1)}px` }"
    >
      <AppIcon v-if="missingUrls.has(clip.source.url)" name="triangle-alert" :size="16" />
      <span v-else-if="clip.source.sourceSeconds === null" class="overview-image" :style="{ backgroundImage: `url(${clip.source.url})` }" />
      <FilmStrip
        v-else-if="sceneWidth > 0"
        :url="clip.source.url"
        :start="clip.start"
        :seconds="clip.seconds"
        :px-per-second="pxPerSecond"
        :height="HEIGHT"
        :visible-from="0"
        :visible-to="sceneWidth"
      />
    </span>
    <span v-if="total > 0" class="overview-playhead" :style="{ left: `${position}px` }" aria-hidden="true" />
  </div>
</template>
