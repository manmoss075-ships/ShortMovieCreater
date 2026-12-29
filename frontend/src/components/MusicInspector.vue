<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useBeatVisit } from '../composables/useBeatVisit.ts'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useWaveform } from '../composables/useWaveform.ts'
import { type AudioClip, audioLength, formatClock, MAX_AUDIO_REPEAT, MAX_MOVIE_SECONDS, MIN_CLIP_SECONDS, repeatAudio, snap } from '../modules/movie.ts'
import { fillMovie, fillsMovie, heardRange, slideMusic, withMusicRange } from '../modules/music.ts'
import { formatDuration } from '../modules/video.ts'
import AppIcon from './AppIcon.vue'
import IconButton from './IconButton.vue'

// 選んだ音楽（音声のクリップ）の設定。listen は、この音を鳴らし始めるとき（プレビューは止める）
const props = defineProps<{ clip: AudioClip }>()
const emit = defineEmits<{ listen: [] }>()

const { total, missingUrls, updateAudio, remove, error } = useMovieEditor()
const { openMusic } = useEditorPanels()
const { editBeat } = useBeatVisit()
const { t } = useLocale()

const missing = computed(() => missingUrls.value.has(props.clip.url))

function change(changes: Partial<AudioClip>) {
  updateAudio(props.clip.key, { ...props.clip, ...changes })
}

function numberOf(event: Event): number {
  return Number((event.target as HTMLInputElement).value)
}

// ---- 聴く

const playing = ref(false)
let player: HTMLAudioElement | null = null

function stop() {
  player?.pause()
  player = null
  playing.value = false
}

// 使うところだけを鳴らす
function toggle() {
  if (playing.value) {
    stop()
    return
  }
  emit('listen')
  const audio = new Audio(props.clip.url)
  player = audio
  playing.value = true
  audio.volume = Math.min(1, props.clip.volume)
  audio.currentTime = props.clip.start
  audio.ontimeupdate = () => {
    if (audio.currentTime >= props.clip.start + props.clip.seconds) stop()
  }
  audio.onended = stop
  audio.play().catch(stop)
}
watch([() => props.clip.key, () => props.clip.url, () => props.clip.start], stop)
watch(
  () => props.clip.volume,
  (volume) => {
    if (player) player.volume = Math.min(1, volume)
  },
)
onBeforeUnmount(stop)

// ---- 使うところ

const peaks = useWaveform(() => (missing.value ? null : { url: props.clip.url, seconds: props.clip.sourceSeconds }))
const heard = computed(() => heardRange(props.clip, total.value))
const heardLabel = computed(() => {
  const { start, end } = heard.value
  const length = Math.round((end - start) * 10) / 10
  return start === 0 ? t({ en: `First ${length}s`, ja: `はじめから${length}秒` }) : t({ en: `${length}s from ${formatClock(start)}`, ja: `${formatClock(start)}から${length}秒` })
})

function percent(seconds: number): string {
  return `${(seconds / props.clip.sourceSeconds) * 100}%`
}

const wave = ref<HTMLElement | null>(null)
// 掴んでいるところ。from は掴んだときのクリップ
let drag: { x: number; edge: 'move' | 'start' | 'end'; from: AudioClip } | null = null

function onDown(event: PointerEvent, edge: 'move' | 'start' | 'end') {
  if (event.button !== 0) return
  event.stopPropagation()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  drag = { x: event.clientX, edge, from: props.clip }
}

function onMove(event: PointerEvent) {
  const width = wave.value?.clientWidth ?? 0
  if (!drag || width === 0) return
  const { from, edge } = drag
  const delta = ((event.clientX - drag.x) / width) * from.sourceSeconds
  const range = heardRange(from, total.value)
  if (edge === 'move') updateAudio(from.key, slideMusic(from, from.start + delta, total.value))
  else if (edge === 'start') updateAudio(from.key, withMusicRange(from, { start: Math.min(range.start + delta, range.end - MIN_CLIP_SECONDS), end: from.start + from.seconds }, total.value))
  else updateAudio(from.key, withMusicRange(from, { start: from.start, end: Math.max(range.end + delta, from.start + MIN_CLIP_SECONDS) }, total.value))
}

function onUp() {
  drag = null
}

// ←→ で、使うところを1秒ずつ動かす
function onKey(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  event.stopPropagation()
  updateAudio(props.clip.key, slideMusic(props.clip, props.clip.start + (event.key === 'ArrowRight' ? 1 : -1), total.value))
}

function onFill(event: Event) {
  updateAudio(props.clip.key, (event.target as HTMLInputElement).checked ? fillMovie(props.clip, total.value) : { ...props.clip, repeat: 1 })
}

// ---- 数字で決める

function setStart(event: Event) {
  const start = snap(Math.min(Math.max(numberOf(event), 0), props.clip.sourceSeconds - MIN_CLIP_SECONDS))
  change({ start, seconds: snap(Math.min(props.clip.seconds, props.clip.sourceSeconds - start)) })
}

async function onEditBeat() {
  const reason = await editBeat(props.clip)
  if (reason) error.value = t(reason)
}
</script>

<template>
  <h2>{{ clip.speech ? t({ en: 'Voice', ja: '声' }) : t({ en: 'Music', ja: '音楽' }) }}</h2>
  <div class="music-head">
    <IconButton bare class="music-play" :icon="playing ? 'pause' : 'play'" :label="playing ? { en: 'Stop', ja: '止める' } : { en: 'Listen', ja: '聴く' }" :disabled="missing" @click="toggle" />
    <span>
      <strong :title="clip.title">{{ clip.title }}</strong>
      <small>{{ clip.beatId ? t({ en: 'Your beat · ', ja: '自分で作ったビート・' }) : '' }}{{ formatDuration(clip.sourceSeconds) }}</small>
    </span>
  </div>
  <p v-if="missing" class="error">
    {{ t({ en: 'This file no longer exists. To export, restore the file, or change or delete the music.', ja: 'このファイルは無くなっています。書き出すには、ファイルを元に戻すか、別の曲にするか、消してください。' }) }}
  </p>

  <div class="side-field">
    <span class="side-label">{{ t({ en: 'Part to use', ja: '使うところ' }) }}<span>{{ heardLabel }}</span></span>
    <div ref="wave" class="music-wave">
      <span v-for="(peak, index) in peaks" :key="index" class="music-bar" :style="{ height: `${Math.max(6, peak * 90)}%` }" aria-hidden="true" />
      <div
        class="music-part"
        role="slider"
        tabindex="0"
        :aria-label="t({ en: 'Part to use (move with ←→)', ja: '使うところ（←→で動かす）' })"
        aria-valuemin="0"
        :aria-valuemax="clip.sourceSeconds"
        :aria-valuenow="clip.start"
        :aria-valuetext="heardLabel"
        :style="{ left: percent(heard.start), width: percent(heard.end - heard.start) }"
        @pointerdown="onDown($event, 'move')"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
        @keydown="onKey"
      >
        <span class="music-edge start" @pointerdown="onDown($event, 'start')" @pointermove.stop="onMove" @pointerup.stop="onUp" @pointercancel.stop="onUp" />
        <span class="music-edge end" @pointerdown="onDown($event, 'end')" @pointermove.stop="onMove" @pointerup.stop="onUp" @pointercancel.stop="onUp" />
      </div>
    </div>
  </div>

  <label class="side-range">
    <span>{{ t({ en: 'Volume', ja: '大きさ' }) }}</span>
    <input type="range" min="0" max="2" step="0.05" :value="clip.volume" @input="change({ volume: numberOf($event) })" />
    <output>{{ Math.round(clip.volume * 100) }}%</output>
  </label>
  <label class="side-check">
    <input type="checkbox" :checked="clip.fadeOut" @change="change({ fadeOut: ($event.target as HTMLInputElement).checked })" />
    {{ t({ en: 'Fade out at the end', ja: '終わりは、だんだん小さくする' }) }}
  </label>
  <label v-if="!clip.speech && total > 0 && (clip.repeat > 1 || !fillsMovie(clip, total))" class="side-check">
    <input type="checkbox" :checked="fillsMovie(clip, total)" @change="onFill" />
    {{ t({ en: 'Repeat to the end of the video', ja: '動画の終わりまで繰り返す' }) }}
  </label>

  <button v-if="!clip.speech" type="button" class="button wide" @click="openMusic(clip.key)">{{ t({ en: 'Change the music', ja: '別の曲にする' }) }}</button>
  <button v-if="clip.beatId" type="button" class="button wide" @click="onEditBeat">{{ t({ en: 'Edit this beat', ja: 'このビートを直す' }) }}</button>

  <details>
    <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Set by numbers', ja: '位置と回数を数字で決める' }) }}</summary>
    <div class="side-grid">
      <label>
        {{ t({ en: 'Position (s)', ja: '置く位置（秒）' }) }}
        <input type="number" min="0" step="0.1" :value="clip.at" @change="change({ at: snap(Math.min(Math.max(numberOf($event), 0), MAX_MOVIE_SECONDS)) })" />
      </label>
      <label>
        {{ t({ en: 'Start in source (s)', ja: 'もとの何秒目から' }) }}
        <input type="number" min="0" step="0.1" :value="clip.start" @change="setStart" />
      </label>
      <label>
        {{ t({ en: 'Length of one play (s)', ja: '1回分の長さ（秒）' }) }}
        <input
          type="number"
          :min="MIN_CLIP_SECONDS"
          step="0.1"
          :value="clip.seconds"
          @change="change({ seconds: snap(Math.min(Math.max(numberOf($event), MIN_CLIP_SECONDS), clip.sourceSeconds - clip.start)) })"
        />
      </label>
      <label>
        {{ t({ en: 'Times to repeat', ja: '繰り返す回数' }) }}
        <input type="number" min="1" :max="MAX_AUDIO_REPEAT" step="1" :value="clip.repeat" @change="updateAudio(clip.key, repeatAudio(clip, numberOf($event)))" />
      </label>
    </div>
    <p class="hint">{{ t({ en: `Total ${audioLength(clip).toFixed(1)}s`, ja: `合計${audioLength(clip).toFixed(1)}秒` }) }}</p>
  </details>
  <div class="side-actions">
    <button type="button" class="button danger" @click="remove(clip.key)">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
  </div>
</template>
