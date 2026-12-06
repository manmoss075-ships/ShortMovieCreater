<script setup lang="ts">
import { computed, ref } from 'vue'
import { useFitScale } from '../composables/useFitScale.ts'
import type { LayoutPlayer } from '../composables/useLayoutPlayer.ts'
import { useLocale } from '../composables/useLocale.ts'
import {
  bandCssOf,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  regionsOf,
  subtitleAt,
  textCssOf,
} from '../modules/layoutPreview.ts'
import { formatTime } from '../modules/youtube.ts'
import type { LayoutSettings, Subtitle, TextStyles } from '../types/api.ts'

// 縦型（9:16）の仕上がりのプレビュー。プレーヤーを兼ね、再生位置に合う時間指定の字幕を重ねる。
// 1080×1920 のまま書き出しと同じ値で文字を置き、枠の幅に合わせて縮めて見せる
// still なら、中央は画像（src は画像の URL）
const props = defineProps<{
  src: string
  still?: boolean
  // 中央の動画（画像）を画面いっぱいに広げ、上部・下部は背景を付けずに重ねる
  fullScreen?: boolean
  player: LayoutPlayer
  layout: LayoutSettings
  styles: TextStyles
  title: string
  artist: string
  bottomText: string
  subtitles: Subtitle[]
}>()

const emit = defineEmits<{ size: [{ width: number; height: number }] }>()

const { t } = useLocale()

// 中央の素材の大きさを知らせる（縦長なら画面いっぱいにするため）
function onImageLoad(event: Event) {
  const image = event.target as HTMLImageElement
  emit('size', { width: image.naturalWidth, height: image.naturalHeight })
}

function onVideoMetadata(event: Event) {
  const video = event.target as HTMLVideoElement
  emit('size', { width: video.videoWidth, height: video.videoHeight })
}

// 中央の枠。画面いっぱいなら全体に広げ、文字のレイヤーの下に回す
const videoRegion = computed(() =>
  props.fullScreen
    ? { top: '0px', height: px(CANVAS_HEIGHT), zIndex: -1 }
    : { top: px(regions.value.video.top), height: px(regions.value.video.height) },
)

const box = ref<HTMLElement | null>(null)
const scale = useFitScale(box, CANVAS_WIDTH)

const regions = computed(() => regionsOf(props.layout))
const subtitle = computed(() => subtitleAt(props.subtitles, props.player.currentTime.value))

// 時間指定の字幕を重ねる場所（中央の動画の枠か、下部）と、その中での寄せ方
const subtitleBox = computed(() => {
  const position = props.styles.subtitle_position
  const region = position === 'bottom' ? regions.value.bottom : regions.value.video
  return {
    top: `${region.top}px`,
    height: `${region.height}px`,
    justifyContent: position === 'center_lower' ? 'flex-end' : 'center',
    paddingBottom: position === 'center_lower' ? `${props.layout.subtitle.margin}px` : '0',
  }
})

function px(value: number): string {
  return `${value}px`
}

// 再生位置のつまみを動かした
function onSeek(event: Event) {
  props.player.seek(Number((event.target as HTMLInputElement).value))
}

// 書き出しと同じく、前後の空白・空行は詰める
const title = computed(() => props.title.trim())
const artist = computed(() => props.artist.trim())
const bottomText = computed(() => props.bottomText.trim())
</script>

<template>
  <figure class="vertical-preview" :aria-label="t({ en: 'Preview of the vertical video', ja: '縦型の仕上がりのプレビュー' })">
    <div ref="box" class="vertical-frame">
      <div
        class="vertical-canvas"
        :style="{
          width: px(CANVAS_WIDTH),
          height: px(CANVAS_HEIGHT),
          transform: `scale(${scale})`,
          background: layout.center.background,
        }"
      >
        <div
          class="vp-region"
          :style="{
            top: 0,
            height: px(regions.top.height),
            gap: px(layout.top.gap),
            background: fullScreen ? 'transparent' : layout.top.background,
          }"
        >
          <!-- タイトルが空のうちは、どこに入るかが分かるよう薄く仮の文字を出す -->
          <p
            :class="['vp-text', { 'vp-placeholder': !title }]"
            :style="textCssOf(styles.title, layout.top.line_spacing, layout.top.padding_x)"
          >
            <span :style="bandCssOf(styles.title)">{{ title || t({ en: 'Title', ja: 'タイトル' }) }}</span>
          </p>
          <p
            v-if="artist"
            class="vp-text"
            :style="textCssOf(styles.artist, layout.top.line_spacing, layout.top.padding_x)"
          >
            <span :style="bandCssOf(styles.artist)">{{ artist }}</span>
          </p>
        </div>

        <div class="vp-region" :style="videoRegion">
          <img
            v-if="still"
            class="vp-video"
            :style="fullScreen ? { objectFit: 'cover' } : undefined"
            :src="src"
            alt=""
            @load="onImageLoad"
            @click="player.toggle"
          />
          <video
            v-else
            :ref="(element) => (player.video.value = element as HTMLVideoElement | null)"
            class="vp-video"
            :style="fullScreen ? { objectFit: 'cover' } : undefined"
            :src="src"
            playsinline
            preload="auto"
            @loadedmetadata="onVideoMetadata"
            @click="player.toggle"
          />
        </div>

        <div
          class="vp-region"
          :style="{
            top: px(regions.bottom.top),
            height: px(regions.bottom.height),
            background: fullScreen ? 'transparent' : layout.bottom.background,
          }"
        >
          <p
            v-if="bottomText"
            class="vp-text"
            :style="{
              ...textCssOf(styles.bottom, layout.bottom.line_spacing, layout.bottom.padding_x),
              transform: `translateY(${styles.bottom_shift_y}px)`,
            }"
          >
            <span :style="bandCssOf(styles.bottom)">{{ bottomText }}</span>
          </p>
        </div>

        <div v-if="subtitle" class="vp-region vp-subtitle" :style="subtitleBox">
          <p class="vp-text" :style="textCssOf(styles.subtitle, layout.subtitle.line_spacing, layout.subtitle.padding_x)">
            <span :style="bandCssOf(styles.subtitle)">{{ subtitle.text.trim() }}</span>
          </p>
        </div>
      </div>
    </div>

    <figcaption class="vp-controls">
      <button
        type="button"
        class="vp-play"
        :aria-label="player.playing.value ? t({ en: 'Pause', ja: '一時停止' }) : t({ en: 'Play', ja: '再生' })"
        @click="player.toggle"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="player.playing.value" d="M7 5h3v14H7zM14 5h3v14h-3z" />
          <path v-else d="M8 5v14l11-7z" />
        </svg>
      </button>
      <input
        type="range"
        class="vp-seek"
        min="0"
        :max="player.duration.value ?? 0"
        step="0.01"
        :value="player.currentTime.value"
        :disabled="player.duration.value === null"
        :aria-label="t({ en: 'Playback position', ja: '再生位置' })"
        :aria-valuetext="formatTime(player.currentTime.value)"
        @input="onSeek"
      />
      <span class="vp-time">
        {{ formatTime(player.currentTime.value) }} / {{ formatTime(player.duration.value ?? 0) }}
      </span>
    </figcaption>
  </figure>
</template>
