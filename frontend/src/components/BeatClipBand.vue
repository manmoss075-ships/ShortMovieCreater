<script setup lang="ts">
import { computed } from 'vue'
import { useClipDrag, type ClipDragResult } from '../composables/useClipDrag.ts'
import { useLocale } from '../composables/useLocale.ts'
import { clipDots, STEPS_PER_BEAT, type PatternState } from '../modules/beat.ts'
import { formatPosition, stepPx, stepsToBeats } from '../modules/timeline.ts'
import type { BeatClip } from '../types/api.ts'

// Timeline の Track のレーンに置いた Clip の帯。パターンの Clip は名前と中のマスを縮めた絵を、
// 音声の Clip（Audio Clip）は名前と波のような絵を出す。素材が消えた音声の Clip は、赤い斜線にする。
// 1回押すと選び（select）、ダブルクリックでそのパターンの編集表示へ（open）。
// ドラッグで動かし（move。Alt/⌥ を押していれば複製して動かす）、右端のつまみで長さを変える（resize）。
// どちらも1拍に吸着し、Shift を押している間は1マス単位にする
const props = defineProps<{
  clip: BeatClip
  pattern: PatternState | null
  audioName: string
  missing: boolean
  selected: boolean
  active: boolean
  pxPerBeat: number
}>()
const emit = defineEmits<{
  select: [clipId: string]
  open: [patternId: string]
  move: [clipId: string, trackId: string | null, start: number, copy: boolean]
  resize: [clipId: string, length: number]
}>()

const { t } = useLocale()

function snap(steps: number, fine: boolean): number {
  const grid = fine ? 1 : STEPS_PER_BEAT
  return Math.round(steps / grid) * grid
}

const drag = useClipDrag(() => props.pxPerBeat, onDragEnd)

// ドラッグしている間の、帯の位置と長さ（マス）
const start = computed(() =>
  drag.mode.value === 'move' ? Math.max(0, snap(props.clip.start_step + drag.steps.value, drag.fine.value)) : props.clip.start_step,
)
const length = computed(() => {
  if (drag.mode.value !== 'resize') return props.clip.length_steps
  const end = snap(props.clip.start_step + props.clip.length_steps + drag.steps.value, drag.fine.value)
  return Math.max(drag.fine.value ? 1 : STEPS_PER_BEAT, end - props.clip.start_step)
})

function onDragEnd(result: ClipDragResult) {
  if (!result.moved) {
    emit('select', props.clip.id)
    return
  }
  if (result.mode === 'move') {
    const next = Math.max(0, snap(props.clip.start_step + result.steps, result.fine))
    emit('move', props.clip.id, result.trackId, next, result.copy)
  } else {
    const end = snap(props.clip.start_step + props.clip.length_steps + result.steps, result.fine)
    emit('resize', props.clip.id, Math.max(result.fine ? 1 : STEPS_PER_BEAT, end - props.clip.start_step))
  }
}

function onOpen() {
  if (props.pattern) emit('open', props.pattern.id)
}

const dots = computed(() => (props.pattern ? clipDots(props.pattern, length.value) : []))
const rows = computed(() => Math.max(props.pattern?.rows.length ?? 1, 1))
const name = computed(() => props.pattern?.name ?? props.audioName)

const label = computed(() => {
  const at = formatPosition(stepsToBeats(start.value))
  if (props.missing) return t({ en: `${name.value}: the audio asset is missing`, ja: `${name.value}：音声の素材がありません` })
  return props.pattern
    ? t({ en: `${name.value}, from ${at}. Double-click to edit`, ja: `${name.value}（${at}から）。ダブルクリックで編集` })
    : t({ en: `Audio ${name.value}, from ${at}`, ja: `音声 ${name.value}（${at}から）` })
})
</script>

<template>
  <div
    :class="[
      'beat-clip',
      {
        audio: !pattern,
        missing,
        selected,
        active,
        dragging: drag.mode.value !== null,
        copying: drag.mode.value === 'move' && drag.copy.value,
      },
    ]"
    :style="{ left: `${start * stepPx(pxPerBeat)}px`, width: `${length * stepPx(pxPerBeat)}px` }"
    role="button"
    tabindex="0"
    :aria-pressed="selected"
    :title="label"
    :aria-label="label"
    @pointerdown="drag.begin($event, 'move')"
    @pointermove="drag.update"
    @pointerup="drag.finish"
    @pointercancel="drag.cancel"
    @dblclick="onOpen"
    @keydown.enter.prevent="onOpen"
    @keydown.space.prevent.stop="emit('select', clip.id)"
  >
    <span class="beat-clip-name">{{ missing ? t({ en: `${name} (missing)`, ja: `${name}（素材がありません）` }) : name }}</span>
    <span v-if="pattern" class="beat-clip-dots" aria-hidden="true">
      <span
        v-for="(dot, index) in dots"
        :key="index"
        class="beat-clip-dot"
        :style="{
          left: `${(dot.step / length) * 100}%`,
          top: `${(dot.row / rows) * 100}%`,
          width: `max(${100 / length}%, 2px)`,
          height: `${100 / rows}%`,
        }"
      />
    </span>
    <span v-else class="beat-clip-wave" aria-hidden="true" />
    <!-- 右端のつまみ。ドラッグで長さを変える -->
    <span
      class="beat-clip-resize"
      :title="t({ en: 'Drag to change the length', ja: 'ドラッグで長さを変える' })"
      @pointerdown="drag.begin($event, 'resize')"
      @pointermove="drag.update"
      @pointerup="drag.finish"
      @pointercancel="drag.cancel"
    />
  </div>
</template>
