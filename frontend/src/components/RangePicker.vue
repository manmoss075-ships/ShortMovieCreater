<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useRangePicker } from '../composables/useRangePicker.ts'
import { useFrameRest } from '../composables/useVideoFrames.ts'
import type { ClipRange } from '../modules/clipRange.ts'
import { formatClock, secondTicks, SNAP_SECONDS } from '../modules/movie.ts'
import { formatDuration } from '../modules/video.ts'
import FilmStrip from './FilmStrip.vue'
import StillFrame from './StillFrame.vue'

// 「使うところを選ぶ」画面。1本の動画のコマを並べた帯の上で、使う範囲を枠で選ぶ。
// initial があれば、その範囲を選び直す（1か所だけ）。無ければ、maxRanges か所まで選べる。
// 閉じると、選んだ範囲を時間の順に close で渡す。やめたときは null
const props = defineProps<{ url: string; title: string; seconds: number; initial: ClipRange | null; maxRanges: number }>()
const emit = defineEmits<{ close: [ranges: ClipRange[] | null] }>()

const { t } = useLocale()

// 帯の高さ（px）。styles/range-picker.css の .range-strip と同じ値
const STRIP_HEIGHT = 96
// 右端の時刻と重なる目盛りは出さない（px）
const LAST_LABEL_PX = 44

const video = ref<HTMLVideoElement | null>(null)
const strip = ref<HTMLElement | null>(null)
const stripWidth = ref(0)
const pxPerSecond = computed(() => stripWidth.value / props.seconds)
const picker = useRangePicker(video, pxPerSecond, { seconds: props.seconds, initial: props.initial, maxRanges: props.initial ? 1 : props.maxRanges })
const { ranges, activeKey, at, playing, dragging, total, canAdd } = picker
// 再生・ドラッグをしている間は、大きなプレビューの邪魔をしないよう、帯のコマをゆっくり取る
useFrameRest(() => playing.value || dragging.value)

const ticks = computed(() =>
  stripWidth.value === 0
    ? []
    : secondTicks(props.seconds, pxPerSecond.value).filter(
        (tick) => tick.level === 'major' && (props.seconds - tick.seconds) * pxPerSecond.value >= LAST_LABEL_PX,
      ),
)

// 動画の向き。読み込むまでは分からない
const portrait = ref<boolean | null>(null)

function onLoaded() {
  const element = video.value
  if (!element) return
  if (element.videoWidth > 0 && element.videoWidth !== element.videoHeight) portrait.value = element.videoHeight > element.videoWidth
  element.currentTime = at.value
}

const about = computed(() => {
  const length = formatDuration(props.seconds)
  if (portrait.value === null) return length
  return portrait.value ? t({ en: `Vertical video · ${length}`, ja: `縦の動画・${length}` }) : t({ en: `Horizontal video · ${length}`, ja: `横の動画・${length}` })
})

const doneLabel = computed(() => {
  if (props.initial) return t({ en: 'Use this part', ja: 'ここにする' })
  const count = ranges.value.length
  return count === 1 ? t({ en: 'Add this part', ja: 'ここを使う' }) : t({ en: `Add these ${count} parts`, ja: `この${count}か所を使う` })
})

function lengthLabel(seconds: number): string {
  const rounded = Math.round(seconds * 10) / 10
  return t({ en: `${rounded}s`, ja: `${rounded}秒` })
}

function px(seconds: number): string {
  return `${seconds * pxPerSecond.value}px`
}

// 画面の横の位置を、もとの動画の秒にする
function secondsAt(clientX: number): number {
  const left = strip.value?.getBoundingClientRect().left ?? 0
  return pxPerSecond.value > 0 ? (clientX - left) / pxPerSecond.value : 0
}

function onStripDown(event: PointerEvent) {
  if (event.button === 0) picker.seek(secondsAt(event.clientX))
}

const EDGES = ['start', 'end'] as const
const EDGE_LABELS = {
  start: { en: 'Start of part', ja: '始まり' },
  end: { en: 'End of part', ja: '終わり' },
} as const

function edgeLabel(edge: 'start' | 'end', index: number): string {
  const label = EDGE_LABELS[edge]
  return t({ en: `${label.en} ${index + 1}`, ja: `${index + 1}か所目の${label.ja}` })
}

// 端にいるとき、←→で0.1秒、Shift を付けると1秒動かす
function onEdgeKey(event: KeyboardEvent, key: number, edge: 'start' | 'end') {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const step = event.shiftKey ? 1 : SNAP_SECONDS
  picker.nudge(key, edge, event.key === 'ArrowRight' ? step : -step)
}

// スペースで再生・停止。ボタンの上では、そのボタンを押す
function onKey(event: KeyboardEvent) {
  if (event.key !== ' ' || event.repeat || (event.target as HTMLElement).closest('button')) return
  event.preventDefault()
  picker.togglePlay()
}

// ---- 開く・閉じる

const dialog = ref<HTMLDialogElement | null>(null)
let result: ClipRange[] | null = null

function finish(chosen: ClipRange[]) {
  result = chosen.map(({ start, end }) => ({ start, end }))
  dialog.value?.close()
}

let observer: ResizeObserver | undefined
onMounted(() => {
  dialog.value?.showModal()
  // 初めは「やめる」にフォーカスが当たり、スペースで再生せずに閉じてしまうので、dialog 自体に移す
  dialog.value?.focus()
  if (!strip.value) return
  observer = new ResizeObserver(([entry]) => {
    stripWidth.value = entry?.contentRect.width ?? 0
  })
  observer.observe(strip.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <!-- Esc でも閉じる（何も足さない）。何もないところを押してもフォーカスが外れないよう、dialog 自体にもフォーカスできるようにする
       （外れると、スペースや Delete が後ろの編集画面に効く） -->
  <dialog ref="dialog" class="range-picker" tabindex="-1" aria-labelledby="range-picker-title" @close="emit('close', result)" @keydown="onKey">
    <header class="range-picker-head">
      <button type="button" class="button-quiet" @click="dialog?.close()">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
      <h2 id="range-picker-title">{{ t({ en: 'Choose the parts to use', ja: '使うところを選ぶ' }) }}</h2>
      <button type="button" class="button-primary" @click="finish(ranges)">{{ doneLabel }}</button>
    </header>

    <div class="range-picker-stage">
      <video ref="video" :src="url" playsinline preload="auto" @loadedmetadata="onLoaded" @seeked="picker.onSeeked" />
      <div class="range-picker-side">
        <div>
          <strong class="range-picker-title">{{ title }}</strong>
          <small>{{ about }}</small>
        </div>
        <div class="range-picker-list">
          <p>
            <span>{{ t({ en: 'Chosen', ja: '選んだところ' }) }}</span>
            <strong>{{ t({ en: `${lengthLabel(total)} in total`, ja: `合わせて${lengthLabel(total)}` }) }}</strong>
          </p>
          <ol>
            <li v-for="(range, index) in ranges" :key="range.key" :class="{ current: range.key === activeKey }">
              <button type="button" class="range-picker-row" :aria-pressed="range.key === activeKey" @click="picker.activate(range.key)">
                <StillFrame :url="url" :seconds="range.start" :hold="dragging" />
                <span>{{ formatClock(range.start, true) }} 〜 {{ formatClock(range.end, true) }}</span>
                <small>{{ lengthLabel(range.end - range.start) }}</small>
              </button>
              <button
                v-if="ranges.length > 1"
                type="button"
                class="button-icon range-picker-remove"
                :aria-label="t({ en: `Remove part ${index + 1}`, ja: `${index + 1}か所目を外す` })"
                @click="picker.remove(range.key)"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </li>
          </ol>
        </div>
        <div class="range-picker-actions">
          <button v-if="!initial && maxRanges > 1" type="button" class="button" :disabled="!canAdd" @click="picker.add">
            {{ t({ en: 'Choose another part', ja: 'もう1か所選ぶ' }) }}
          </button>
          <button type="button" class="button" @click="finish([{ start: 0, end: picker.limit }])">
            {{ t({ en: 'Use the whole video', ja: '切らずに全部使う' }) }}
          </button>
        </div>
      </div>
    </div>

    <footer class="range-picker-foot">
      <div class="range-picker-play">
        <button
          type="button"
          :aria-label="playing ? t({ en: 'Stop', ja: '停止' }) : t({ en: 'Play the chosen parts', ja: '選んだところを再生' })"
          @click="picker.togglePlay"
        >
          <span aria-hidden="true">{{ playing ? '■' : '▶' }}</span>
        </button>
        <span class="range-picker-time">{{ formatClock(at, true) }} / {{ formatClock(seconds, true) }}</span>
        <small>{{ t({ en: 'Drag the ends of the white frame while watching the picture', ja: '絵を見ながら、白い枠の端を動かす' }) }}</small>
      </div>
      <div ref="strip" class="range-strip" @pointerdown="onStripDown">
        <FilmStrip
          :url="url"
          :start="0"
          :seconds="seconds"
          :px-per-second="pxPerSecond"
          :height="STRIP_HEIGHT"
          :visible-from="0"
          :visible-to="stripWidth"
          front
        />
        <!-- 選んでいないところを暗くする。それぞれの範囲の前と、最後の範囲の後ろ -->
        <span
          v-for="(range, index) in ranges"
          :key="`shade-${range.key}`"
          class="range-shade"
          :style="{ left: px(ranges[index - 1]?.end ?? 0), width: px(range.start - (ranges[index - 1]?.end ?? 0)) }"
        />
        <span class="range-shade" :style="{ left: px(ranges.at(-1)?.end ?? 0), right: 0 }" />
        <div
          v-for="(range, index) in ranges"
          :key="range.key"
          :class="['range-frame', { current: range.key === activeKey }]"
          :style="{ left: px(range.start), width: px(range.end - range.start) }"
          @pointerdown.stop="picker.grab($event, range.key, 'move', secondsAt($event.clientX))"
        >
          <span
            v-for="edge in EDGES"
            :key="edge"
            :class="['range-edge', edge]"
            role="slider"
            tabindex="0"
            :aria-label="edgeLabel(edge, index)"
            aria-valuemin="0"
            :aria-valuemax="picker.limit"
            :aria-valuenow="range[edge]"
            :aria-valuetext="formatClock(range[edge], true)"
            @pointerdown.stop="picker.grab($event, range.key, edge, range[edge])"
            @keydown="onEdgeKey($event, range.key, edge)"
          />
        </div>
        <span class="range-playhead" :style="{ left: px(at) }" aria-hidden="true" />
      </div>
      <div class="range-ticks" aria-hidden="true">
        <span v-for="tick in ticks" :key="tick.seconds" :style="{ left: px(tick.seconds) }">{{ tick.label }}</span>
        <span class="last">{{ formatDuration(seconds) }}</span>
      </div>
    </footer>
  </dialog>
</template>
