<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBeatMaker } from '../composables/useBeatMaker.ts'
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
  MAX_TRACKS,
  MIN_BPM,
  PAD_KEYS,
  variantsOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
} from '../modules/beat.ts'
import type { BeatGenre, BeatInstrument } from '../types/api.ts'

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
  addTrack,
  switchVariant,
  removeTrack,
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

// 最後の行の下の「+」を押して、足す音を選んでいる間は true
const addOpen = ref(false)

function addInstrument(instrument: BeatInstrument) {
  addTrack(instrument)
  addOpen.value = false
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

function strike(trackIndex: number) {
  const track = pattern.value.tracks[trackIndex]
  if (!track) return
  void hitPad(trackIndex)
  litPads.value = new Set(litPads.value).add(track.key)
  window.clearTimeout(padTimers.get(track.key))
  padTimers.set(
    track.key,
    window.setTimeout(() => {
      const next = new Set(litPads.value)
      next.delete(track.key)
      litPads.value = next
    }, PAD_FLASH_MS),
  )
}

// キーボードでパッドを叩く。文字を入力している欄では叩かない
function onPadKey(event: KeyboardEvent) {
  if (tab.value !== 'beats' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, select, textarea, [contenteditable="true"]')) return
  const trackIndex = PAD_KEYS.indexOf(event.key.toLowerCase())
  if (trackIndex < 0 || trackIndex >= pattern.value.tracks.length) return
  event.preventDefault()
  strike(trackIndex)
}

// 保存していない変更を捨ててよいか聞く
function canDiscard(): boolean {
  return !dirty.value || window.confirm('保存していない変更があります。捨てて進めますか？')
}

function openBeat(id: string) {
  if (canDiscard()) void open(id)
}

// ジャンルを選ぶと、打ち込みがそのジャンルの見本に入れ替わる。やめたら選ぶ欄を元に戻す
function chooseGenre(select: HTMLSelectElement) {
  const ok =
    !dirty.value ||
    window.confirm('ジャンルを選ぶと、打ち込みがそのジャンルの見本に入れ替わります。保存していない変更を捨てて進めますか？')
  if (ok) setGenre(select.value as BeatGenre)
  else select.value = pattern.value.genre ?? ''
}

function startNew() {
  if (canDiscard()) newBeat()
}

function removeBeat(id: string, name: string) {
  if (window.confirm(`「${name}」を一覧から削除しますか？`)) void remove(id)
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

function stepLabel(trackIndex: number, index: number): string {
  const track = pattern.value.tracks[trackIndex]
  const bar = Math.floor(index / STEPS_PER_BAR) + 1
  const position = (index % STEPS_PER_BAR) + 1
  const step = track.steps[index]
  const state = step ? (step.note ? `オン、高さ ${step.note}` : 'オン') : 'オフ'
  return `${INSTRUMENTS[track.instrument].label} ${bar}小節目の${position}マス目（${state}）`
}

// 点いている音程のマスは、↑↓ キー（Shift で1オクターブ）で高さを変える
function onStepKey(event: KeyboardEvent, trackIndex: number, index: number) {
  const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
  if (direction === 0 || !pattern.value.tracks[trackIndex].steps[index]) return
  if (!isPitched(pattern.value.tracks[trackIndex].instrument)) return
  event.preventDefault()
  shiftPitch(trackIndex, index, direction * (event.shiftKey ? 12 : 1))
}

// 点いている音程のマスは、ホイールでも高さを変える
function onStepWheel(event: WheelEvent, trackIndex: number, index: number) {
  if (!pattern.value.tracks[trackIndex].steps[index] || !isPitched(pattern.value.tracks[trackIndex].instrument)) return
  event.preventDefault()
  if (event.deltaY !== 0) shiftPitch(trackIndex, index, event.deltaY < 0 ? 1 : -1)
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

function formatDate(value: string): string {
  return new Date(value).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })
}
</script>

<template>
  <section class="beat-maker">
    <h2>Beat Editor</h2>

    <!-- 打ち込みの部分は、ドラムマシンの本体のような1枚のパネルにまとめる -->
    <div class="beat-machine">
      <!-- 液晶の表示窓。名前・テンポ・小節 -->
      <form class="beat-settings beat-display" @submit.prevent>
        <label class="beat-name">
          名前
          <input v-model="pattern.name" type="text" maxlength="100" />
        </label>
        <label class="beat-genre">
          ジャンル
          <select :value="pattern.genre ?? ''" @change="chooseGenre($event.target as HTMLSelectElement)">
            <option v-if="pattern.genre === null" value="" disabled>選んでいません</option>
            <option v-for="genre in GENRE_IDS" :key="genre" :value="genre">{{ GENRES[genre].label }}</option>
          </select>
        </label>
        <label class="beat-bpm">
          テンポ（BPM）
          <input
            type="number"
            :min="MIN_BPM"
            :max="MAX_BPM"
            :value="pattern.bpm"
            @change="setBpm(Number(($event.target as HTMLInputElement).value))"
          />
        </label>
        <label class="beat-bars">
          小節
          <select :value="pattern.bars" @change="setBars(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="bars in BAR_CHOICES" :key="bars" :value="bars">{{ bars }}小節</option>
          </select>
        </label>
      </form>

      <div class="beat-transport">
        <button type="button" :class="['beat-play', { playing }]" :disabled="loadingSounds" @click="togglePlay">
          {{ loadingSounds ? '読み込み中…' : playing ? '■ 停止' : '▶ 再生' }}
        </button>
        <button
          type="button"
          :class="['beat-record', { on: recording }]"
          :aria-pressed="recording"
          title="点けて再生しながらパッドを叩くと、叩いたタイミングのマスに打ち込みます"
          @click="recording = !recording"
        >
          ● 記録
        </button>
        <span class="beat-status">
          {{ beatId ? (dirty ? '保存していない変更があります' : '保存済み') : 'まだ保存していません' }}
        </span>
      </div>

      <div class="beat-pads" role="group" aria-label="パッド">
        <button
          v-for="(track, trackIndex) in pattern.tracks"
          :key="track.key"
          type="button"
          :class="['beat-pad', { lit: litPads.has(track.key) }]"
          :aria-keyshortcuts="PAD_KEYS[trackIndex]"
          @pointerdown.prevent="strike(trackIndex)"
          @keydown.enter.prevent="strike(trackIndex)"
          @keydown.space.prevent="strike(trackIndex)"
        >
          <span class="beat-pad-name">{{ INSTRUMENTS[track.instrument].label }}</span>
          <kbd class="beat-pad-key">{{ PAD_KEYS[trackIndex]?.toUpperCase() }}</kbd>
        </button>
      </div>

      <div class="beat-grid" role="group" aria-label="打ち込み">
        <div class="beat-row beat-ruler" aria-hidden="true">
          <span class="beat-track-head" />
          <span class="beat-steps">
            <span
              v-for="index in pattern.bars * STEPS_PER_BAR"
              :key="index"
              :class="['beat-ruler-cell', { 'beat-head': (index - 1) % STEPS_PER_BEAT === 0, 'bar-head': (index - 1) % STEPS_PER_BAR === 0 && index > 1 }]"
            >
              <span :class="['beat-led', { on: index - 1 === currentStep }]" />
              <span class="beat-ruler-label">{{
                (index - 1) % STEPS_PER_BEAT === 0
                  ? `${Math.floor((index - 1) / STEPS_PER_BAR) + 1}.${(((index - 1) % STEPS_PER_BAR) / STEPS_PER_BEAT) + 1}`
                  : ''
              }}</span>
            </span>
          </span>
        </div>
        <div v-for="(track, trackIndex) in pattern.tracks" :key="track.key" class="beat-row">
          <span class="beat-track-head">
            <button
              type="button"
              class="beat-track-name"
              :title="`${INSTRUMENTS[track.instrument].label}を鳴らしてみる`"
              @click="audition(trackIndex)"
            >
              {{ INSTRUMENTS[track.instrument].label }}
            </button>
            <template v-if="variantsOf(track.instrument).length > 1">
              <button
                type="button"
                class="beat-variant"
                title="前の種類に替える（打ち込みはそのまま）"
                :aria-label="`${INSTRUMENTS[track.instrument].label}を前の種類に替える`"
                @click="switchVariant(trackIndex, -1)"
              >
                ‹
              </button>
              <button
                type="button"
                class="beat-variant"
                title="次の種類に替える（打ち込みはそのまま）"
                :aria-label="`${INSTRUMENTS[track.instrument].label}を次の種類に替える`"
                @click="switchVariant(trackIndex, 1)"
              >
                ›
              </button>
            </template>
          </span>
          <span class="beat-steps">
            <button
              v-for="(step, index) in track.steps"
              :key="index"
              type="button"
              :class="stepClass(track.instrument, index, step !== null)"
              :aria-pressed="step !== null"
              :aria-label="stepLabel(trackIndex, index)"
              @click="toggle(trackIndex, index)"
              @keydown="onStepKey($event, trackIndex, index)"
              @wheel="onStepWheel($event, trackIndex, index)"
            >
              {{ step?.note ?? '' }}
            </button>
          </span>
          <label class="beat-volume">
            <span class="visually-hidden">{{ INSTRUMENTS[track.instrument].label }}の音量</span>
            <input v-model.number="track.volume" type="range" min="0" max="1" step="0.05" />
          </label>
          <button
            type="button"
            class="link danger beat-remove"
            :aria-label="`${INSTRUMENTS[track.instrument].label}の行を消す`"
            @click="removeTrack(trackIndex)"
          >
            消す
          </button>
        </div>
        <!-- 最後の行の下の「+」。押すと音の一覧が開き、選んだ音の行を足す -->
        <div class="beat-add">
          <button
            type="button"
            class="beat-add-button"
            :aria-expanded="addOpen"
            :disabled="pattern.tracks.length >= MAX_TRACKS"
            :title="pattern.tracks.length >= MAX_TRACKS ? `行は${MAX_TRACKS}行までです` : '音を追加'"
            aria-label="音を追加"
            @click="addOpen = !addOpen"
          >
            +
          </button>
          <span v-if="pattern.tracks.length >= MAX_TRACKS" class="note">行は{{ MAX_TRACKS }}行までです。</span>
          <div v-else-if="addOpen" class="beat-add-choices" role="group" aria-label="追加する音">
            <button
              v-for="id in INSTRUMENT_IDS"
              :key="id"
              type="button"
              class="beat-track-name"
              @click="addInstrument(id)"
            >
              {{ INSTRUMENTS[id].label }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div class="beat-actions">
      <button type="button" :disabled="saving" @click="save()">
        {{ saving ? '保存中…' : beatId ? '上書き保存' : '保存' }}
      </button>
      <button v-if="beatId" type="button" class="plain" :disabled="saving" @click="save(true)">別のビートとして保存</button>
      <button type="button" class="plain" @click="startNew">新しいビート</button>
      <button type="button" class="plain beat-export-open" @click="openExport">出力</button>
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
      <h3 id="beat-export-title">音声ファイルに書き出す</h3>
      <form class="script-form beat-export" @submit.prevent="submitExport">
        <fieldset class="beat-length">
          <legend>長さ</legend>
          <label class="check">
            <input v-model="exportMode" type="radio" value="repeat" />
            <span>
              パターンを
              <input
                v-model.number="repeatTimes"
                class="beat-repeat"
                type="number"
                min="1"
                :max="MAX_REPEAT"
                :disabled="exportMode !== 'repeat'"
                aria-label="くり返す回数"
              />
              回くり返す
            </span>
          </label>
          <label class="check">
            <input v-model="exportMode" type="radio" value="seconds" />
            <span>
              秒数で決める
              <select v-model.number="exportSecondsChoice" :disabled="exportMode !== 'seconds'" aria-label="秒数">
                <option v-for="seconds in EXPORT_SECONDS_CHOICES" :key="seconds" :value="seconds">{{ seconds }}秒</option>
              </select>
              <small>パターンをくり返し、最後は途中でも切ります</small>
            </span>
          </label>
        </fieldset>
        <fieldset class="beat-format">
          <legend>形式</legend>
          <label class="check">
            <input v-model="format" type="radio" value="wav" />
            <span>WAV<small>音が劣化しません。あとで加工するとき向き</small></span>
          </label>
          <label class="check">
            <input v-model="format" type="radio" value="mp3" />
            <span>mp3<small>ファイルが小さく、どこでも再生できます</small></span>
          </label>
        </fieldset>
        <p class="hint">書き出す長さ: {{ exportDuration.toFixed(1) }}秒</p>
        <p v-if="exportProblem" class="note">{{ exportProblem }}</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <div class="beat-export-actions">
          <button type="button" class="plain" :disabled="exporting" @click="closeExport">閉じる</button>
          <button type="submit" :disabled="exporting || exportProblem !== ''">
            {{ exporting ? '書き出し中…' : '書き出す' }}
          </button>
        </div>
      </form>
    </dialog>


    <p v-if="error && !exportOpen" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="beat-notice" role="status">{{ notice }}</p>

    <h3>保存したビート</h3>
    <p v-if="beats.length === 0" class="placeholder">まだありません。「保存」を押すと、ここに並びます。</p>
    <ul v-else class="beat-list">
      <li v-for="beat in beats" :key="beat.id" :class="{ selected: beat.id === beatId }">
        <span class="beat-list-text">
          <span class="beat-list-name">{{ beat.name }}</span>
          <span class="beat-list-meta">{{ beat.genre ? `${GENRES[beat.genre].label}・` : '' }}BPM {{ beat.bpm }}・{{ beat.bars }}小節・{{ formatDate(beat.updated_at) }}</span>
        </span>
        <button type="button" class="link" @click="openBeat(beat.id)">開く</button>
        <button type="button" class="link danger" @click="removeBeat(beat.id, beat.name)">削除</button>
      </li>
    </ul>
  </section>
</template>
