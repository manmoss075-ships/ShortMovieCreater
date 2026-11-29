<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { clipDots, type PatternState } from '../modules/beat.ts'
import { formatPosition, stepPx, stepsToBeats } from '../modules/timeline.ts'
import type { BeatClip } from '../types/api.ts'

// Timeline の Track のレーンに置いた Clip（パターン）の帯。名前と、中のマスを縮めた絵を出す。
// 押す（ダブルクリックも）と open を出す（そのパターンの編集表示に移る）。active は、編集中のパターンの Clip
const props = defineProps<{ clip: BeatClip; pattern: PatternState; pxPerBeat: number; active: boolean }>()
const emit = defineEmits<{ open: [patternId: string] }>()

const { t } = useLocale()

const left = computed(() => props.clip.start_step * stepPx(props.pxPerBeat))
const width = computed(() => props.clip.length_steps * stepPx(props.pxPerBeat))
const dots = computed(() => clipDots(props.pattern, props.clip.length_steps))
const rows = computed(() => Math.max(props.pattern.rows.length, 1))

const label = computed(() =>
  t({
    en: `${props.pattern.name}, from ${formatPosition(stepsToBeats(props.clip.start_step))}. Open to edit`,
    ja: `${props.pattern.name}（${formatPosition(stepsToBeats(props.clip.start_step))}から）。押して編集`,
  }),
)
</script>

<template>
  <button
    type="button"
    :class="['beat-clip', { active }]"
    :style="{ left: `${left}px`, width: `${width}px` }"
    :title="label"
    :aria-label="label"
    @click="emit('open', pattern.id)"
    @dblclick="emit('open', pattern.id)"
  >
    <span class="beat-clip-name">{{ pattern.name }}</span>
    <span class="beat-clip-dots" aria-hidden="true">
      <span
        v-for="(dot, index) in dots"
        :key="index"
        class="beat-clip-dot"
        :style="{
          left: `${(dot.step / clip.length_steps) * 100}%`,
          top: `${(dot.row / rows) * 100}%`,
          width: `max(${100 / clip.length_steps}%, 2px)`,
          height: `${100 / rows}%`,
        }"
      />
    </span>
  </button>
</template>
