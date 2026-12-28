<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { clipVolume, DEFAULT_FRAMING, MAX_IMAGE_ZOOM, MAX_MOVIE_SECONDS, MIN_CLIP_SECONDS, snap, splitVideoClip, videoAt, type VideoClip, zoomFraming } from '../modules/movie.ts'
import FilmStrip from './FilmStrip.vue'
import JoinFields from './JoinFields.vue'
import SceneAi from './SceneAi.vue'

// 選んだ場面の設定
const props = defineProps<{ clip: VideoClip }>()

const { videoClips, playhead, missingUrls, originalVolume, updateVideo, repickRange, splitAtPlayhead, duplicate, remove } = useMovieEditor()
const { t } = useLocale()

const index = computed(() => videoClips.value.findIndex((clip) => clip.key === props.clip.key))
const next = computed(() => videoClips.value[index.value + 1] ?? null)
const missing = computed(() => missingUrls.value.has(props.clip.source.url))
const source = computed(() => props.clip.source.sourceSeconds)

function numberOf(event: Event): number {
  return Number((event.target as HTMLInputElement).value)
}

// ---- 使うところ

const strip = ref<HTMLElement | null>(null)
const stripWidth = ref(0)
let observer: ResizeObserver | undefined
onMounted(() => {
  if (!strip.value) return
  observer = new ResizeObserver(([entry]) => (stripWidth.value = entry?.contentRect.width ?? 0))
  observer.observe(strip.value)
})
onBeforeUnmount(() => observer?.disconnect())

function setStart(event: Event) {
  if (source.value === null) return
  const start = snap(Math.min(Math.max(numberOf(event), 0), source.value - MIN_CLIP_SECONDS))
  updateVideo(props.clip.key, { ...props.clip, start, seconds: snap(Math.min(props.clip.seconds, source.value - start)) })
}

function setSeconds(event: Event) {
  const limit = source.value === null ? MAX_MOVIE_SECONDS : source.value - props.clip.start
  updateVideo(props.clip.key, { ...props.clip, seconds: snap(Math.min(Math.max(numberOf(event), MIN_CLIP_SECONDS), limit)) })
}

// ---- 映し方・音

function setFull(full: boolean) {
  if (full !== (props.clip.framing !== null)) updateVideo(props.clip.key, { ...props.clip, framing: full ? { ...DEFAULT_FRAMING } : null })
}

// 拡大する。まだ決めていなければ、画面いっぱいに広げて真ん中を映すところから
function setZoom(event: Event) {
  updateVideo(props.clip.key, { ...props.clip, framing: zoomFraming(props.clip.framing ?? DEFAULT_FRAMING, numberOf(event) / 100) })
}

const volume = computed(() => clipVolume(props.clip, originalVolume.value))

// ---- 分ける

// 再生位置がこの場面の中にあって、分けられるか
const canSplit = computed(() => {
  const found = videoAt(videoClips.value, playhead.value)
  return found?.index === index.value && splitVideoClip(props.clip, found.offset) !== null
})
</script>

<template>
  <h2>{{ t({ en: `Scene ${index + 1}`, ja: `場面${index + 1}` }) }}</h2>
  <p class="side-source" :title="clip.source.title">{{ clip.source.title }}</p>
  <p v-if="missing" class="error">
    {{
      t({
        en: 'This file no longer exists. The scene is kept. To export, restore the file or delete the scene.',
        ja: 'このファイルは無くなっています。場面は残してあります。書き出すには、ファイルを元に戻すか、場面を消してください。',
      })
    }}
  </p>

  <div class="side-field">
    <span class="side-label">
      {{ source === null ? t({ en: 'How long to show', ja: '出す長さ' }) : t({ en: 'Part to use', ja: '使うところ' }) }}
      <span>{{ t({ en: `${clip.seconds}s`, ja: `${clip.seconds}秒` }) }}</span>
    </span>
    <template v-if="source !== null">
      <button v-if="!missing" ref="strip" type="button" class="side-strip" :aria-label="t({ en: 'Open large and choose again', ja: '大きく開いて選び直す' })" @click="repickRange(clip)">
        <FilmStrip v-if="stripWidth > 0" :url="clip.source.url" :start="0" :seconds="source" :px-per-second="stripWidth / source" :height="56" :visible-from="0" :visible-to="stripWidth" />
        <span class="side-strip-part" :style="{ left: `${(clip.start / source) * 100}%`, width: `${(clip.seconds / source) * 100}%` }" />
      </button>
      <button type="button" class="link" :disabled="missing" @click="repickRange(clip)">{{ t({ en: 'Open large and choose again', ja: '大きく開いて選び直す' }) }}</button>
    </template>
    <!-- 再生位置が場面の境目を越えると、この欄は描き直される。打っている途中の数字が消えないよう、場面が変わったときだけ入れ直す -->
    <div class="side-row">
      <label v-if="source !== null">
        {{ t({ en: 'From (s)', ja: 'もとの何秒目から' }) }}
        <input v-memo="[clip]" type="number" min="0" step="0.1" :value="clip.start" @change="setStart" />
      </label>
      <label>
        {{ t({ en: 'Length (s)', ja: '長さ（秒）' }) }}
        <input v-memo="[clip]" type="number" :min="MIN_CLIP_SECONDS" step="0.1" :value="clip.seconds" @change="setSeconds" />
      </label>
    </div>
  </div>

  <div class="side-field">
    <span class="side-label">{{ t({ en: 'How to show it', ja: '映し方' }) }}</span>
    <div class="segments" role="group" :aria-label="t({ en: 'How to show it', ja: '映し方' })">
      <button type="button" :aria-pressed="clip.framing !== null" @click="setFull(true)">{{ t({ en: 'Fill the frame', ja: '画面いっぱい' }) }}</button>
      <button type="button" :aria-pressed="clip.framing === null" @click="setFull(false)">{{ t({ en: 'Show it all', ja: '全体を入れる' }) }}</button>
    </div>
    <label class="side-range">
      <span>{{ t({ en: 'Zoom', ja: '拡大' }) }}</span>
      <input type="range" min="100" :max="MAX_IMAGE_ZOOM * 100" step="5" :value="Math.round((clip.framing?.zoom ?? 1) * 100)" @input="setZoom" />
      <output>{{ Math.round((clip.framing?.zoom ?? 1) * 100) }}%</output>
    </label>
    <p class="hint">{{ t({ en: 'Drag the picture in the preview to choose what to show; scroll to zoom.', ja: 'プレビューの映像を掴むと映すところを、ホイールで拡大を変えられます。' }) }}</p>
  </div>

  <div v-if="source !== null" class="side-field">
    <label class="side-range">
      <span>{{ t({ en: 'Original sound', ja: 'もとの音の大きさ' }) }}</span>
      <input type="range" min="0" max="1" step="0.05" :value="volume" @input="updateVideo(clip.key, { ...clip, volume: numberOf($event) })" />
      <output>{{ Math.round(volume * 100) }}%</output>
    </label>
    <button v-if="clip.volume !== null" type="button" class="link" @click="updateVideo(clip.key, { ...clip, volume: null })">
      {{ t({ en: 'Same as the whole project', ja: '作品全体の大きさに合わせる' }) }}
    </button>
  </div>

  <JoinFields v-if="next" :previous="clip" :next="next" :label="{ en: 'Into the next scene', ja: '次の場面へのつなぎ' }" />

  <div class="side-actions">
    <button
      type="button"
      class="quiet-button"
      :disabled="!canSplit"
      :title="canSplit ? t({ en: 'Split at the playhead (S)', ja: '再生位置で分ける（S）' }) : t({ en: 'Move the playhead inside this scene to split it', ja: 'この場面の途中に再生位置を動かすと、そこで分けられます' })"
      @click="splitAtPlayhead"
    >
      {{ t({ en: 'Split', ja: '分ける' }) }}
    </button>
    <button type="button" class="quiet-button" @click="duplicate(clip.key)">{{ t({ en: 'Duplicate', ja: '複製' }) }}</button>
    <button type="button" class="quiet-button danger" @click="remove(clip.key)">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
  </div>
  <SceneAi :clip="clip" />
</template>
