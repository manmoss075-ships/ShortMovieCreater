<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useTimelineView } from '../composables/useTimelineView.ts'
import { formatTime } from '../modules/youtube.ts'
import {
  barsToBeats,
  barsToPx,
  beatsToSeconds,
  MAX_PX_PER_BEAT,
  MIN_PX_PER_BEAT,
  pxToStep,
  stepPx,
  zoomPercent,
} from '../modules/timeline.ts'
import { STEPS_PER_BEAT } from '../modules/beat.ts'

// Beat Editor の中央の Timeline。上に小節・拍の目盛り（ルーラー）を置き、その下に行（レーン）を並べる。
// 横にスクロールし、拡大・縮小できる。どの行も、左の見出しの列はスクロールしても左に残す。
// 行は「lanes」のスロットで足す（Track のレーンを入れるところ）。スロットには、1拍の幅（pxPerBeat）と
// 時間の部分の幅（contentWidth）を渡す。行が無いあいだは、目盛りの線だけの空の行を1つ出す。
// headWidth は左の見出しの列の幅（px）。patternBars を渡すと、目盛りにパターンの範囲（その先は繰り返し）を示す。
// 行の下（スクロールの外）に置くものは「after」のスロットで足す。
// playheadStep を渡すと、その位置（Timeline の頭からのマス）に再生位置の縦線（Playhead）を引く。
// 目盛りを押すと、その位置（拍の頭。Shift を押していればマス）を seek で知らせる
const props = withDefaults(
  defineProps<{ totalBars: number; bpm: number; headWidth?: number; patternBars?: number; playheadStep?: number | null }>(),
  {
    headWidth: 128,
    patternBars: undefined,
    playheadStep: null,
  },
)
const emit = defineEmits<{ seek: [step: number] }>()

const { t } = useLocale()

const scroller = ref<HTMLElement | null>(null)
const { pxPerBeat, contentWidth, ticks, zoomIn, zoomOut, resetZoom, onWheel } = useTimelineView(
  toRef(props, 'totalBars'),
  scroller,
  toRef(props, 'headWidth'),
)

// 目盛りの上の、パターンの範囲の帯の幅（px）。パターンの範囲を示さないなら null
const patternWidth = computed(() => (props.patternBars === undefined ? null : barsToPx(props.patternBars, pxPerBeat.value)))

// 目盛りの文字にマウスを重ねたときに出す、その位置の時刻
function tickTitle(bar: number, beat: number): string {
  const seconds = beatsToSeconds(barsToBeats(bar - 1) + beat - 1, props.bpm)
  return t({ en: `Bar ${bar}, beat ${beat} (${formatTime(seconds)})`, ja: `${bar}小節目の${beat}拍目（${formatTime(seconds)}）` })
}

// 目盛りを押した位置から、Playhead を置くマスを決める
function onRulerDown(event: PointerEvent) {
  const ruler = event.currentTarget as HTMLElement
  const step = pxToStep(event.clientX - ruler.getBoundingClientRect().left, pxPerBeat.value)
  emit('seek', event.shiftKey ? step : Math.floor(step / STEPS_PER_BEAT) * STEPS_PER_BEAT)
}

// Playhead の左端からの位置（見出しの列も含めた、スクロールの中の px）
const playheadLeft = computed(() =>
  props.playheadStep === null ? null : props.headWidth + props.playheadStep * stepPx(pxPerBeat.value),
)

// 行の背景に引く、小節・拍の線の間隔
const gridStyle = computed(() => ({
  width: `${contentWidth.value}px`,
  '--timeline-beat': `${pxPerBeat.value}px`,
}))
</script>

<template>
  <section class="beat-timeline" :aria-label="t({ en: 'Timeline', ja: 'タイムライン' })" :style="{ '--timeline-head-width': `${headWidth}px` }">
    <div class="timeline-toolbar">
      <h3>{{ t({ en: 'Timeline', ja: 'タイムライン' }) }}</h3>
      <div class="timeline-zoom" role="group" :aria-label="t({ en: 'Zoom', ja: '拡大・縮小' })">
        <button
          type="button"
          class="plain"
          :disabled="pxPerBeat <= MIN_PX_PER_BEAT"
          :aria-label="t({ en: 'Zoom out', ja: '縮小' })"
          :title="t({ en: 'Zoom out (Ctrl/⌘ + wheel also works)', ja: '縮小（Ctrl/⌘ を押しながらホイールでも）' })"
          @click="zoomOut"
        >
          −
        </button>
        <button
          type="button"
          class="plain timeline-zoom-value"
          :title="t({ en: 'Reset zoom', ja: '拡大・縮小を元に戻す' })"
          @click="resetZoom"
        >
          {{ zoomPercent(pxPerBeat) }}%
        </button>
        <button
          type="button"
          class="plain"
          :disabled="pxPerBeat >= MAX_PX_PER_BEAT"
          :aria-label="t({ en: 'Zoom in', ja: '拡大' })"
          :title="t({ en: 'Zoom in (Ctrl/⌘ + wheel also works)', ja: '拡大（Ctrl/⌘ を押しながらホイールでも）' })"
          @click="zoomIn"
        >
          +
        </button>
      </div>
    </div>

    <div ref="scroller" class="timeline-scroll" @wheel="onWheel">
      <div class="timeline-row timeline-ruler-row">
        <span class="timeline-head timeline-corner">{{ t({ en: 'Bar', ja: '小節' }) }}</span>
        <div
          class="timeline-ruler"
          :style="{ width: `${contentWidth}px` }"
          :title="t({ en: 'Click to move the playhead here', ja: '押すと、ここに再生位置を置きます' })"
          aria-hidden="true"
          @pointerdown="onRulerDown"
        >
          <span v-if="patternWidth !== null" class="timeline-pattern-range" :style="{ width: `${patternWidth}px` }" />
          <span
            v-if="patternWidth !== null && patternWidth < contentWidth"
            class="timeline-repeat-range"
            :style="{ left: `${patternWidth}px` }"
          >
            {{ t({ en: 'Repeats', ja: 'くり返し' }) }}
          </span>
          <span
            v-for="tick in ticks"
            :key="`${tick.bar}.${tick.beat}`"
            :class="['timeline-tick', tick.kind]"
            :style="{ left: `${tick.x}px` }"
            :title="tickTitle(tick.bar, tick.beat)"
          >
            <span v-if="tick.label" class="timeline-tick-label">{{ tick.label }}</span>
          </span>
        </div>
      </div>

      <!-- 再生位置の縦線（Playhead）。目盛りから一番下の行まで引く -->
      <span v-if="playheadLeft !== null" class="timeline-playhead" :style="{ left: `${playheadLeft}px` }" aria-hidden="true" />

      <slot name="lanes" v-bind="{ pxPerBeat, contentWidth, gridStyle }">
        <div class="timeline-row">
          <span class="timeline-head" />
          <div class="timeline-lane" :style="gridStyle" />
        </div>
      </slot>
    </div>

    <slot name="after" v-bind="{ pxPerBeat }" />
  </section>
</template>
