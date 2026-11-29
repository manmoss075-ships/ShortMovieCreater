<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBeatMaker } from '../composables/useBeatMaker.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import {
  EXPORT_SECONDS_CHOICES,
  GENRE_IDS,
  GENRES,
  INSTRUMENT_IDS,
  INSTRUMENTS,
  isPitched,
  MAX_BARS,
  MAX_BPM,
  MAX_REPEAT,
  MAX_ROWS,
  MAX_TRACKS,
  MIN_BPM,
  PAD_KEYS,
  rowsOf,
  variantsOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  type TrackState,
} from '../modules/beat.ts'
import { barsToPx, DEFAULT_TIMELINE_BARS, repeatedSteps, STEP_NOTE_MIN_PX, stepPx, stepsEditable } from '../modules/timeline.ts'
import type { BeatGenre, BeatInstrument, BeatSummary } from '../types/api.ts'
import BeatTimeline from './BeatTimeline.vue'

const {
  pattern,
  beatId,
  dirty,
  beats,
  saving,
  exporting,
  error,
  notice,
  exportMode,
  repeatTimes,
  exportSecondsChoice,
  format,
  recording,
  exportDuration,
  exportProblem,
  playing,
  currentStep,
  loadingSounds,
  setBpm,
  setBars,
  addRow,
  switchVariant,
  removeRow,
  addTrack,
  removeTrack,
  renameTrack,
  toggle,
  shiftPitch,
  audition,
  hitPad,
  togglePlay,
  stop,
  dispose,
  newBeat,
  setGenre,
  refresh,
  open,
  save,
  remove,
  exportAudio,
} = useBeatMaker()
const { tab } = useNavigation()
const { t, intl } = useLocale()

// Timeline の左の見出しの列の幅（px）。行はパッド・名前・種類・音量・消すを、Track は開閉・名前・M・S・音量・＋・消すを1行に並べる
const LANE_HEAD_WIDTH = 288

// Track の見出しの「+」を押して、その Track に足す音を選んでいる間は、その Track のID
const addTo = ref<string | null>(null)
const addTrackName = computed(() => pattern.value.tracks.find((track) => track.id === addTo.value)?.name ?? '')

function addInstrument(instrument: BeatInstrument) {
  if (addTo.value) addRow(addTo.value, instrument)
  addTo.value = null
}

// Track を消す。行が入っていれば、一緒に消してよいか聞く
function confirmRemoveTrack(track: TrackState) {
  const count = rowsOf(pattern.value, track.id).length
  if (
    count > 0 &&
    !window.confirm(
      t({
        en: `Delete the track “${track.name}” and its ${count === 1 ? 'row' : `${count} rows`}?`,
        ja: `Track「${track.name}」と、中の${count}行を消しますか？`,
      }),
    )
  ) {
    return
  }
  if (addTo.value === track.id) addTo.value = null
  removeTrack(track.id)
}

// 閉じた Track の見出しのレーンに、中の行で点いているマスをまとめて薄く見せる（パターンの範囲だけ）
function trackHits(trackId: string): number[] {
  const positions = new Set<number>()
  for (const row of rowsOf(pattern.value, trackId)) row.steps.forEach((step, index) => step && positions.add(index))
  return [...positions]
}
const exportDialog = ref<HTMLDialogElement | null>(null)
const exportOpen = ref(false)
const BAR_CHOICES = Array.from({ length: MAX_BARS }, (_, i) => i + 1)

// ほかのタブに移ったら、鳴らしっぱなしにしない
watch(tab, (next) => {
  if (next !== 'beats') stop()
})

onMounted(() => {
  void refresh()
  window.addEventListener('keydown', onPadKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onPadKey)
  dispose()
})

// 叩いたパッドを、少しのあいだ光らせる
const PAD_FLASH_MS = 120
const litPads = ref(new Set<string>())
const padTimers = new Map<string, number>()

function strike(rowIndex: number) {
  const row = pattern.value.rows[rowIndex]
  if (!row) return
  void hitPad(rowIndex)
  litPads.value = new Set(litPads.value).add(row.key)
  window.clearTimeout(padTimers.get(row.key))
  padTimers.set(
    row.key,
    window.setTimeout(() => {
      const next = new Set(litPads.value)
      next.delete(row.key)
      litPads.value = next
    }, PAD_FLASH_MS),
  )
}

// キーボードでパッドを叩く。文字を入力している欄では叩かない
function onPadKey(event: KeyboardEvent) {
  if (tab.value !== 'beats' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, select, textarea, [contenteditable="true"]')) return
  // 閉じている Track の行も、キーでは叩ける
  const rowIndex = PAD_KEYS.indexOf(event.key.toLowerCase())
  if (rowIndex < 0 || rowIndex >= pattern.value.rows.length) return
  event.preventDefault()
  strike(rowIndex)
}

// 保存していない変更を捨ててよいか聞く
function canDiscard(): boolean {
  return !dirty.value || window.confirm(t({ en: 'You have unsaved changes. Discard them and continue?', ja: '保存していない変更があります。捨てて進めますか？' }))
}

function openBeat(id: string) {
  if (canDiscard()) void open(id)
}

// ジャンルを選ぶと、打ち込みがそのジャンルの見本に入れ替わる。やめたら選ぶ欄を元に戻す
function chooseGenre(select: HTMLSelectElement) {
  const ok =
    !dirty.value ||
    window.confirm(
      t({
        en: 'Choosing a genre replaces the pattern with that genre’s example. Discard unsaved changes and continue?',
        ja: 'ジャンルを選ぶと、打ち込みがそのジャンルの見本に入れ替わります。保存していない変更を捨てて進めますか？',
      }),
    )
  if (ok) setGenre(select.value as BeatGenre)
  else select.value = pattern.value.genre ?? ''
}

function startNew() {
  if (canDiscard()) newBeat()
}

function removeBeat(id: string, name: string) {
  if (window.confirm(t({ en: `Delete “${name}” from the list?`, ja: `「${name}」を一覧から削除しますか？` }))) void remove(id)
}

// 拍の頭・小節の頭のマスは、見分けやすいよう印を付ける。1拍（8マス）ごとに色の濃さを変える
function stepClass(trackInstrument: BeatInstrument, index: number, on: boolean) {
  return [
    'beat-step',
    {
      on,
      pitched: on && isPitched(trackInstrument),
      'beat-head': index % STEPS_PER_BEAT === 0,
      'beat-group-even': Math.floor(index / STEPS_PER_BEAT) % 2 === 1,
      'bar-head': index % STEPS_PER_BAR === 0 && index > 0,
      current: index === currentStep.value,
    },
  ]
}

function stepLabel(rowIndex: number, index: number): string {
  const track = pattern.value.rows[rowIndex]
  const bar = Math.floor(index / STEPS_PER_BAR) + 1
  const position = (index % STEPS_PER_BAR) + 1
  const step = track.steps[index]
  const state = step
    ? step.note
      ? t({ en: `on, pitch ${step.note}`, ja: `オン、高さ ${step.note}` })
      : t({ en: 'on', ja: 'オン' })
    : t({ en: 'off', ja: 'オフ' })
  const label = t(INSTRUMENTS[track.instrument].label)
  return t({ en: `${label}, bar ${bar}, step ${position} (${state})`, ja: `${label} ${bar}小節目の${position}マス目（${state}）` })
}

// 点いている音程のマスは、↑↓ キー（Shift で1オクターブ）で高さを変える
function onStepKey(event: KeyboardEvent, rowIndex: number, index: number) {
  const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
  if (direction === 0 || !pattern.value.rows[rowIndex].steps[index]) return
  if (!isPitched(pattern.value.rows[rowIndex].instrument)) return
  event.preventDefault()
  shiftPitch(rowIndex, index, direction * (event.shiftKey ? 12 : 1))
}

// 点いている音程のマスは、ホイールでも高さを変える。Ctrl/⌘ を押しているときは、Timeline の拡大・縮小に任せる
function onStepWheel(event: WheelEvent, rowIndex: number, index: number) {
  if (event.ctrlKey || event.metaKey) return
  if (!pattern.value.rows[rowIndex].steps[index] || !isPitched(pattern.value.rows[rowIndex].instrument)) return
  event.preventDefault()
  if (event.deltaY !== 0) shiftPitch(rowIndex, index, event.deltaY < 0 ? 1 : -1)
}

// 書き出しの設定を開く。開くときは前の結果の知らせを消す
function openExport() {
  error.value = ''
  notice.value = ''
  exportDialog.value?.showModal()
  exportOpen.value = true
}

function closeExport() {
  if (!exporting.value) exportDialog.value?.close()
}

// 書き出している途中は、Esc で閉じない
function onExportCancel(event: Event) {
  if (exporting.value) event.preventDefault()
}

// 書き出せたら閉じて、ページの知らせで結果を見せる。失敗したら開いたままにする
async function submitExport() {
  await exportAudio()
  if (!error.value) exportDialog.value?.close()
}

// 保存したビートの一覧の、ジャンル・テンポ・小節・更新日時の行
function beatMeta(beat: BeatSummary): string {
  const bars = t({ en: beat.bars === 1 ? '1 bar' : `${beat.bars} bars`, ja: `${beat.bars}小節` })
  const parts = [`BPM ${beat.bpm}`, bars, formatDate(beat.updated_at)]
  if (beat.genre) parts.unshift(GENRES[beat.genre].label)
  return parts.join(t({ en: ' · ', ja: '・' }))
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString(intl.value, { dateStyle: 'short', timeStyle: 'short' })
}
</script>

<template>
  <section class="beat-maker">
    <h2>Beat Editor</h2>

    <!-- 打ち込みの部分は、ドラムマシンの本体のような1枚のパネルにまとめる。
         上に名前・テンポなどと再生・記録を並べ、中央の Timeline の行（レーン）で打ち込む -->
    <div class="beat-machine">
      <!-- 液晶の表示窓。名前・テンポ・小節 -->
      <form class="beat-settings beat-display" @submit.prevent>
        <label class="beat-name">
          {{ t({ en: 'Name', ja: '名前' }) }}
          <input v-model="pattern.name" type="text" maxlength="100" />
        </label>
        <label class="beat-genre">
          {{ t({ en: 'Genre', ja: 'ジャンル' }) }}
          <select :value="pattern.genre ?? ''" @change="chooseGenre($event.target as HTMLSelectElement)">
            <option v-if="pattern.genre === null" value="" disabled>{{ t({ en: 'Not selected', ja: '選んでいません' }) }}</option>
            <option v-for="genre in GENRE_IDS" :key="genre" :value="genre">{{ GENRES[genre].label }}</option>
          </select>
        </label>
        <label class="beat-bpm">
          {{ t({ en: 'Tempo (BPM)', ja: 'テンポ（BPM）' }) }}
          <input
            type="number"
            :min="MIN_BPM"
            :max="MAX_BPM"
            :value="pattern.bpm"
            @change="setBpm(Number(($event.target as HTMLInputElement).value))"
          />
        </label>
        <label class="beat-bars">
          {{ t({ en: 'Bars', ja: '小節' }) }}
          <select :value="pattern.bars" @change="setBars(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="bars in BAR_CHOICES" :key="bars" :value="bars">{{ t({ en: bars === 1 ? '1 bar' : `${bars} bars`, ja: `${bars}小節` }) }}</option>
          </select>
        </label>
      </form>

      <div class="beat-transport">
        <button type="button" :class="['beat-play', { playing }]" :disabled="loadingSounds" @click="togglePlay">
          {{
            loadingSounds
              ? t({ en: 'Loading…', ja: '読み込み中…' })
              : playing
                ? t({ en: '■ Stop', ja: '■ 停止' })
                : t({ en: '▶ Play', ja: '▶ 再生' })
          }}
        </button>
        <button
          type="button"
          :class="['beat-record', { on: recording }]"
          :aria-pressed="recording"
          :title="t({ en: 'Turn on and hit the pads during playback to record hits on the nearest step', ja: '点けて再生しながらパッドを叩くと、叩いたタイミングのマスに打ち込みます' })"
          @click="recording = !recording"
        >
          {{ t({ en: '● Rec', ja: '● 記録' }) }}
        </button>
        <span class="beat-status">
          {{
            beatId
              ? dirty
                ? t({ en: 'Unsaved changes', ja: '保存していない変更があります' })
                : t({ en: 'Saved', ja: '保存済み' })
              : t({ en: 'Not saved yet', ja: 'まだ保存していません' })
          }}
        </span>
      </div>

      <!-- 中央の Timeline。行ごとに、左の見出し（パッド・名前・種類・音量・消す）と、目盛りにそろえたマスを並べる。
           マスを押せるのはパターンの範囲だけで、その先は点いているマスを薄く繰り返して見せる -->
      <BeatTimeline
        class="beat-timeline-main"
        :total-bars="DEFAULT_TIMELINE_BARS"
        :bpm="pattern.bpm"
        :head-width="LANE_HEAD_WIDTH"
        :pattern-bars="pattern.bars"
      >
        <template #lanes="{ pxPerBeat, gridStyle }">
          <template v-for="track in pattern.tracks" :key="track.id">
            <!-- Track の見出しの行。開閉・名前・ミュート・ソロ・音量・音を足す・Track を消す -->
            <div
              :class="['timeline-row', 'beat-track-row', { muted: track.muted, collapsed: track.collapsed }]"
              role="group"
              :aria-label="t({ en: `Track ${track.name}`, ja: `Track ${track.name}` })"
            >
              <span class="timeline-head beat-track-head">
                <button
                  type="button"
                  class="beat-track-toggle"
                  :aria-expanded="!track.collapsed"
                  :title="track.collapsed ? t({ en: 'Show rows', ja: '行を開く' }) : t({ en: 'Hide rows', ja: '行を閉じる' })"
                  :aria-label="
                    track.collapsed
                      ? t({ en: `Show the rows of ${track.name}`, ja: `${track.name}の行を開く` })
                      : t({ en: `Hide the rows of ${track.name}`, ja: `${track.name}の行を閉じる` })
                  "
                  @click="track.collapsed = !track.collapsed"
                >
                  {{ track.collapsed ? '▸' : '▾' }}
                </button>
                <input
                  class="beat-track-title"
                  type="text"
                  maxlength="100"
                  :value="track.name"
                  :aria-label="t({ en: 'Track name', ja: 'Track の名前' })"
                  @change="
                    renameTrack(track.id, ($event.target as HTMLInputElement).value);
                    ($event.target as HTMLInputElement).value = track.name
                  "
                />
                <button
                  type="button"
                  :class="['beat-track-switch', 'mute', { on: track.muted }]"
                  :aria-pressed="track.muted"
                  :title="t({ en: 'Mute (silence this track)', ja: 'ミュート（この Track を鳴らさない）' })"
                  :aria-label="t({ en: `Mute ${track.name}`, ja: `${track.name}をミュート` })"
                  @click="track.muted = !track.muted"
                >
                  M
                </button>
                <button
                  type="button"
                  :class="['beat-track-switch', 'solo', { on: track.solo }]"
                  :aria-pressed="track.solo"
                  :title="t({ en: 'Solo (play only soloed tracks)', ja: 'ソロ（ソロの Track だけを鳴らす）' })"
                  :aria-label="t({ en: `Solo ${track.name}`, ja: `${track.name}をソロ` })"
                  @click="track.solo = !track.solo"
                >
                  S
                </button>
                <label class="beat-volume beat-track-volume">
                  <span class="visually-hidden">{{ t({ en: `${track.name} track volume`, ja: `${track.name}の Track の音量` }) }}</span>
                  <input v-model.number="track.volume" type="range" min="0" max="1" step="0.05" />
                </label>
                <button
                  type="button"
                  class="beat-track-add"
                  :aria-expanded="addTo === track.id"
                  :disabled="pattern.rows.length >= MAX_ROWS"
                  :title="
                    pattern.rows.length >= MAX_ROWS
                      ? t({ en: `Up to ${MAX_ROWS} rows`, ja: `行は${MAX_ROWS}行までです` })
                      : t({ en: `Add a sound to ${track.name}`, ja: `${track.name}に音を追加` })
                  "
                  :aria-label="t({ en: `Add a sound to ${track.name}`, ja: `${track.name}に音を追加` })"
                  @click="addTo = addTo === track.id ? null : track.id"
                >
                  +
                </button>
                <button
                  type="button"
                  class="beat-remove"
                  :title="t({ en: 'Delete this track', ja: 'この Track を消す' })"
                  :aria-label="t({ en: `Delete the track ${track.name}`, ja: `Track ${track.name}を消す` })"
                  @click="confirmRemoveTrack(track)"
                >
                  ×
                </button>
              </span>
              <div class="timeline-lane beat-lane beat-track-lane" :style="gridStyle">
                <!-- 閉じているときは、中の行で点いているマスをまとめて薄く見せる -->
                <span v-if="track.collapsed" class="beat-lane-rest" aria-hidden="true">
                  <span
                    v-for="position in trackHits(track.id)"
                    :key="position"
                    class="beat-ghost"
                    :style="{ left: `${position * stepPx(pxPerBeat)}px`, width: `${stepPx(pxPerBeat)}px` }"
                  />
                </span>
                <span v-else-if="rowsOf(pattern, track.id).length === 0" class="beat-track-empty">
                  {{ t({ en: 'No sounds yet. Add one with +.', ja: 'まだ音がありません。＋で追加します。' }) }}
                </span>
              </div>
            </div>

            <!-- Track に入っている行（音）。閉じている Track の行は出さない -->
            <template v-for="(row, rowIndex) in pattern.rows" :key="row.key">
              <div
                v-if="row.trackId === track.id && !track.collapsed"
                class="timeline-row beat-lane-row"
                role="group"
                :aria-label="t(INSTRUMENTS[row.instrument].label)"
              >
                <span class="timeline-head beat-lane-head">
                  <button
                    type="button"
                    :class="['beat-lane-pad', { lit: litPads.has(row.key) }]"
                    :aria-keyshortcuts="PAD_KEYS[rowIndex]"
                    :title="t({ en: 'Pad: hit to play (records while ● Rec is on)', ja: 'パッド：叩くと鳴る（● 記録を点けていると打ち込む）' })"
                    :aria-label="t({ en: `Hit the ${t(INSTRUMENTS[row.instrument].label)} pad`, ja: `${t(INSTRUMENTS[row.instrument].label)}のパッドを叩く` })"
                    @pointerdown.prevent="strike(rowIndex)"
                    @keydown.enter.prevent="strike(rowIndex)"
                    @keydown.space.prevent="strike(rowIndex)"
                  >
                    <kbd>{{ PAD_KEYS[rowIndex]?.toUpperCase() }}</kbd>
                  </button>
                  <button
                    type="button"
                    class="beat-track-name"
                    :title="t({ en: `Play ${t(INSTRUMENTS[row.instrument].label)}`, ja: `${t(INSTRUMENTS[row.instrument].label)}を鳴らしてみる` })"
                    @click="audition(rowIndex)"
                  >
                    {{ t(INSTRUMENTS[row.instrument].label) }}
                  </button>
                  <template v-if="variantsOf(row.instrument).length > 1">
                    <button
                      type="button"
                      class="beat-variant"
                      :title="t({ en: 'Switch to the previous variation (keeps the pattern)', ja: '前の種類に替える（打ち込みはそのまま）' })"
                      :aria-label="t({ en: `Switch ${t(INSTRUMENTS[row.instrument].label)} to the previous variation`, ja: `${t(INSTRUMENTS[row.instrument].label)}を前の種類に替える` })"
                      @click="switchVariant(rowIndex, -1)"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      class="beat-variant"
                      :title="t({ en: 'Switch to the next variation (keeps the pattern)', ja: '次の種類に替える（打ち込みはそのまま）' })"
                      :aria-label="t({ en: `Switch ${t(INSTRUMENTS[row.instrument].label)} to the next variation`, ja: `${t(INSTRUMENTS[row.instrument].label)}を次の種類に替える` })"
                      @click="switchVariant(rowIndex, 1)"
                    >
                      ›
                    </button>
                  </template>
                  <label class="beat-volume">
                    <span class="visually-hidden">{{ t({ en: `${t(INSTRUMENTS[row.instrument].label)} volume`, ja: `${t(INSTRUMENTS[row.instrument].label)}の音量` }) }}</span>
                    <input v-model.number="row.volume" type="range" min="0" max="1" step="0.05" />
                  </label>
                  <button
                    type="button"
                    class="beat-remove"
                    :title="t({ en: 'Remove this row', ja: 'この行を消す' })"
                    :aria-label="t({ en: `Remove the ${t(INSTRUMENTS[row.instrument].label)} row`, ja: `${t(INSTRUMENTS[row.instrument].label)}の行を消す` })"
                    @click="removeRow(rowIndex)"
                  >
                    ×
                  </button>
                </span>
                <div class="timeline-lane beat-lane" :style="gridStyle">
                  <!-- パターンの範囲のマス。目盛りの小節・拍にそろえて並べる -->
                  <span
                    :class="['beat-lane-steps', { locked: !stepsEditable(pxPerBeat) }]"
                    :style="{ width: `${barsToPx(pattern.bars, pxPerBeat)}px`, gridTemplateColumns: `repeat(${row.steps.length}, 1fr)` }"
                  >
                    <button
                      v-for="(step, index) in row.steps"
                      :key="index"
                      type="button"
                      :class="stepClass(row.instrument, index, step !== null)"
                      :aria-pressed="step !== null"
                      :aria-label="stepLabel(rowIndex, index)"
                      :title="step?.note ?? undefined"
                      :disabled="!stepsEditable(pxPerBeat)"
                      @click="toggle(rowIndex, index)"
                      @keydown="onStepKey($event, rowIndex, index)"
                      @wheel="onStepWheel($event, rowIndex, index)"
                    >
                      {{ step && stepPx(pxPerBeat) >= STEP_NOTE_MIN_PX ? (step.note ?? '') : '' }}
                    </button>
                  </span>
                  <!-- パターンの先は、くり返したときに点くマスを薄く見せる（押せない） -->
                  <span
                    class="beat-lane-rest"
                    :style="{ left: `${barsToPx(pattern.bars, pxPerBeat)}px` }"
                    aria-hidden="true"
                  >
                    <span
                      v-for="position in repeatedSteps(row.steps, pattern.bars, DEFAULT_TIMELINE_BARS)"
                      :key="position"
                      :class="['beat-ghost', { pitched: isPitched(row.instrument) }]"
                      :style="{
                        left: `${(position - pattern.bars * STEPS_PER_BAR) * stepPx(pxPerBeat)}px`,
                        width: `${stepPx(pxPerBeat)}px`,
                      }"
                    />
                  </span>
                </div>
              </div>
            </template>
          </template>

          <!-- 最後の Track の下の「+」。押すと Track を後ろに足す -->
          <div class="timeline-row beat-lane-row beat-add-row">
            <span class="timeline-head beat-lane-head">
              <button
                type="button"
                class="beat-add-button"
                :disabled="pattern.tracks.length >= MAX_TRACKS"
                :title="
                  pattern.tracks.length >= MAX_TRACKS
                    ? t({ en: `Up to ${MAX_TRACKS} tracks`, ja: `Track は${MAX_TRACKS}個までです` })
                    : t({ en: 'Add track', ja: 'Track を追加' })
                "
                :aria-label="t({ en: 'Add track', ja: 'Track を追加' })"
                @click="addTrack()"
              >
                +
              </button>
              <span class="beat-add-label">{{
                pattern.tracks.length >= MAX_TRACKS
                  ? t({ en: `Up to ${MAX_TRACKS} tracks.`, ja: `Track は${MAX_TRACKS}個までです。` })
                  : t({ en: 'Add track', ja: 'Track を追加' })
              }}</span>
            </span>
            <div class="timeline-lane beat-lane" :style="gridStyle" />
          </div>
        </template>

        <template #after="{ pxPerBeat }">
          <p v-if="!stepsEditable(pxPerBeat)" class="note beat-zoom-note">
            {{ t({ en: 'Zoom in to enter steps.', ja: '拡大すると打ち込めます。' }) }}
          </p>
          <div
            v-if="addTo !== null && pattern.rows.length < MAX_ROWS"
            class="beat-add-choices"
            role="group"
            :aria-label="t({ en: `Sound to add to ${addTrackName}`, ja: `${addTrackName}に追加する音` })"
          >
            <span class="beat-add-choices-title">{{ t({ en: `Add to ${addTrackName}:`, ja: `${addTrackName}に追加：` }) }}</span>
            <button
              v-for="id in INSTRUMENT_IDS"
              :key="id"
              type="button"
              class="beat-track-name"
              @click="addInstrument(id)"
            >
              {{ t(INSTRUMENTS[id].label) }}
            </button>
          </div>
        </template>
      </BeatTimeline>
    </div>

    <div class="beat-actions">
      <button type="button" :disabled="saving" @click="save()">
        {{
          saving
            ? t({ en: 'Saving…', ja: '保存中…' })
            : beatId
              ? t({ en: 'Save', ja: '上書き保存' })
              : t({ en: 'Save', ja: '保存' })
        }}
      </button>
      <button v-if="beatId" type="button" class="plain" :disabled="saving" @click="save(true)">
        {{ t({ en: 'Save as new beat', ja: '別のビートとして保存' }) }}
      </button>
      <button type="button" class="plain" @click="startNew">{{ t({ en: 'New beat', ja: '新しいビート' }) }}</button>
      <button type="button" class="plain beat-export-open" @click="openExport">{{ t({ en: 'Export', ja: '出力' }) }}</button>
    </div>

    <!-- 書き出しの設定は「出力」を押したときだけ開く -->
    <dialog
      ref="exportDialog"
      class="beat-export-dialog"
      aria-labelledby="beat-export-title"
      @cancel="onExportCancel"
      @close="exportOpen = false"
      @click.self="closeExport"
    >
      <h3 id="beat-export-title">{{ t({ en: 'Export to an audio file', ja: '音声ファイルに書き出す' }) }}</h3>
      <form class="script-form beat-export" @submit.prevent="submitExport">
        <fieldset class="beat-length">
          <legend>{{ t({ en: 'Length', ja: '長さ' }) }}</legend>
          <label class="check">
            <input v-model="exportMode" type="radio" value="repeat" />
            <span>
              {{ t({ en: 'Repeat the pattern', ja: 'パターンを' }) }}
              <input
                v-model.number="repeatTimes"
                class="beat-repeat"
                type="number"
                min="1"
                :max="MAX_REPEAT"
                :disabled="exportMode !== 'repeat'"
                :aria-label="t({ en: 'Number of repeats', ja: 'くり返す回数' })"
              />
              {{ t({ en: 'times', ja: '回くり返す' }) }}
            </span>
          </label>
          <label class="check">
            <input v-model="exportMode" type="radio" value="seconds" />
            <span>
              {{ t({ en: 'Set in seconds', ja: '秒数で決める' }) }}
              <select v-model.number="exportSecondsChoice" :disabled="exportMode !== 'seconds'" :aria-label="t({ en: 'Seconds', ja: '秒数' })">
                <option v-for="seconds in EXPORT_SECONDS_CHOICES" :key="seconds" :value="seconds">{{ t({ en: `${seconds} s`, ja: `${seconds}秒` }) }}</option>
              </select>
              <small>{{ t({ en: 'Repeats the pattern and cuts off at the end, even mid-pattern', ja: 'パターンをくり返し、最後は途中でも切ります' }) }}</small>
            </span>
          </label>
        </fieldset>
        <fieldset class="beat-format">
          <legend>{{ t({ en: 'Format', ja: '形式' }) }}</legend>
          <label class="check">
            <input v-model="format" type="radio" value="wav" />
            <span>WAV<small>{{ t({ en: 'Lossless. Best if you will edit it later', ja: '音が劣化しません。あとで加工するとき向き' }) }}</small></span>
          </label>
          <label class="check">
            <input v-model="format" type="radio" value="mp3" />
            <span>mp3<small>{{ t({ en: 'Small file that plays anywhere', ja: 'ファイルが小さく、どこでも再生できます' }) }}</small></span>
          </label>
        </fieldset>
        <p class="hint">
          {{
            t({
              en: `Export length: ${exportDuration.toFixed(1)} s`,
              ja: `書き出す長さ: ${exportDuration.toFixed(1)}秒`,
            })
          }}
        </p>
        <p v-if="exportProblem" class="note">{{ exportProblem }}</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <div class="beat-export-actions">
          <button type="button" class="plain" :disabled="exporting" @click="closeExport">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
          <button type="submit" :disabled="exporting || exportProblem !== ''">
            {{ exporting ? t({ en: 'Exporting…', ja: '書き出し中…' }) : t({ en: 'Export', ja: '書き出す' }) }}
          </button>
        </div>
      </form>
    </dialog>


    <p v-if="error && !exportOpen" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="beat-notice" role="status">{{ notice }}</p>

    <h3>{{ t({ en: 'Saved beats', ja: '保存したビート' }) }}</h3>
    <p v-if="beats.length === 0" class="placeholder">
      {{ t({ en: 'Nothing yet. Beats you save will appear here.', ja: 'まだありません。「保存」を押すと、ここに並びます。' }) }}
    </p>
    <ul v-else class="beat-list">
      <li v-for="beat in beats" :key="beat.id" :class="{ selected: beat.id === beatId }">
        <span class="beat-list-text">
          <span class="beat-list-name">{{ beat.name }}</span>
          <span class="beat-list-meta">{{ beatMeta(beat) }}</span>
        </span>
        <button type="button" class="link" @click="openBeat(beat.id)">{{ t({ en: 'Open', ja: '開く' }) }}</button>
        <button type="button" class="link danger" @click="removeBeat(beat.id, beat.name)">{{ t({ en: 'Delete', ja: '削除' }) }}</button>
      </li>
    </ul>
  </section>
</template>
