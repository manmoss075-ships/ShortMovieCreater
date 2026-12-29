<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBeatMaker } from '../composables/useBeatMaker.ts'
import { useBeatVisit } from '../composables/useBeatVisit.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import {
  EXPORT_SECONDS_CHOICES,
  findPattern,
  GENRE_IDS,
  GENRES,
  INSTRUMENT_IDS,
  INSTRUMENTS,
  isPitched,
  MAX_BARS,
  MAX_BPM,
  MAX_PATTERNS,
  MAX_REPEAT,
  MAX_ROWS,
  MAX_TRACKS,
  MIN_BPM,
  PAD_KEYS,
  patternsOf,
  variantsOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  stepSeconds,
  type PatternState,
  type TrackState,
} from '../modules/beat.ts'
import { ACCEPT_AUDIO, assetName } from '../modules/asset.ts'
import { barsToPx, repeatedSteps, STEP_NOTE_MIN_PX, stepPx, stepsEditable, timelineBars } from '../modules/timeline.ts'
import { formatTime } from '../modules/youtube.ts'
import type { Asset, BeatClip, BeatGenre, BeatInstrument, BeatSummary } from '../types/api.ts'
import AssetGrid from './AssetGrid.vue'
import BeatClipBand from './BeatClipBand.vue'
import BeatTimeline from './BeatTimeline.vue'
import DraftNotice from './DraftNotice.vue'

const {
  beat,
  view,
  playheadStep,
  selection,
  playingTrackId,
  toggleTrackPlay,
  selectionLabel,
  selectRange,
  selectedClipId,
  audioAssets,
  missingClipIds,
  seek,
  selectClip,
  moveClip,
  resizeClip,
  duplicateClip,
  removeClip,
  loadAudioAssets,
  placeAudio,
  uploadAudio,
  removeMissingClips,
  editingId,
  editing,
  editingTrack,
  lengthSteps,
  beatId,
  dirty,
  draft,
  startOver,
  beats,
  saving,
  exporting,
  error,
  notice,
  exportMode,
  repeatTimes,
  exportSecondsChoice,
  format,
  exportDownload,
  exportSaveAsset,
  recording,
  exportDuration,
  exportProblem,
  playing,
  currentStep,
  loadingSounds,
  setBpm,
  setBars,
  showArrangement,
  editPattern,
  placePattern,
  addPattern,
  duplicatePattern,
  renamePattern,
  removePattern,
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

// Timeline の左の見出しの列の幅（px）。行はパッド・名前・種類・音量・消すを、Track は開閉・名前・▶（アレンジ表示）・M・S・音量・＋・消すを1行に並べる
const LANE_HEAD_WIDTH = 344

// Timeline に出す小節の数。アレンジのいちばん後ろの Clip の先に少し余白を足す
const totalBars = computed(() => timelineBars(lengthSteps.value))
const editingRows = computed(() => editing.value?.rows ?? [])

// 編集中のパターンの Track の見出しの「+」を押して、足す音を選んでいる間は true
const adding = ref(false)
watch(editingId, () => (adding.value = false))

function addInstrument(instrument: BeatInstrument) {
  addRow(instrument)
  adding.value = false
}

// Track を消す。パターンが入っていれば、一緒に消してよいか聞く
function confirmRemoveTrack(track: TrackState) {
  const count = patternsOf(beat.value, track.id).length
  if (
    count > 0 &&
    !window.confirm(
      t({
        en: `Delete the track “${track.name}” and its ${count === 1 ? 'pattern' : `${count} patterns`}?`,
        ja: `Track「${track.name}」と、中のパターン${count}個を消しますか？`,
      }),
    )
  ) {
    return
  }
  removeTrack(track.id)
}

// パターンを消す。置いてある Clip も一緒に消えることを確かめる
function confirmRemovePattern(pattern: PatternState) {
  if (window.confirm(t({ en: `Delete the pattern “${pattern.name}” and its clips?`, ja: `パターン「${pattern.name}」と、置いてある Clip を消しますか？` }))) {
    removePattern(pattern.id)
  }
}

// 閉じた Track の見出しのレーンに、編集中のパターンで点いているマスをまとめて薄く見せる（パターンの範囲だけ）
function patternHits(pattern: PatternState): number[] {
  const positions = new Set<number>()
  for (const row of pattern.rows) row.steps.forEach((step, index) => step && positions.add(index))
  return [...positions]
}

// Track に置いた Clip と、帯に出すもの（パターンの Clip はそのパターン、音声の Clip は素材の名前と、素材が消えたか）。
// 指すパターンが無い Clip は出さない
type PlacedClip = { clip: BeatClip; pattern: PatternState | null; audioName: string; missing: boolean }

function placedClips(track: TrackState): PlacedClip[] {
  return track.clips.flatMap((clip): PlacedClip[] => {
    if (clip.asset_id !== null) {
      const asset = audioAssets.value.find((item) => item.id === clip.asset_id)
      return [{ clip, pattern: null, audioName: asset ? t(assetName(asset)) : t({ en: 'Audio', ja: '音声' }), missing: missingClipIds.value.includes(clip.id) }]
    }
    const pattern = findPattern(beat.value, clip.pattern_id)
    return pattern ? [{ clip, pattern, audioName: '', missing: false }] : []
  })
}

// 選んでいる Clip と、その名前
const selectedClip = computed(() => {
  for (const track of beat.value.tracks) {
    const item = placedClips(track).find((entry) => entry.clip.id === selectedClipId.value)
    if (item) return item
  }
  return null
})

// 音声の Clip を置くダイアログ。開いているあいだは、置く先の Track のID
const audioDialog = ref<HTMLDialogElement | null>(null)
const audioTrackId = ref<string | null>(null)
const audioTrackName = computed(() => beat.value.tracks.find((track) => track.id === audioTrackId.value)?.name ?? '')
const audioFile = ref<HTMLInputElement | null>(null)
// 開くたびに素材の一覧を作り直し、アップロードしたばかりの音声も出す
const audioDialogKey = ref(0)

function openAudioDialog(trackId: string) {
  audioTrackId.value = trackId
  audioDialogKey.value++
  void loadAudioAssets()
  audioDialog.value?.showModal()
}

async function chooseAudio(asset: Asset) {
  if (audioTrackId.value) await placeAudio(audioTrackId.value, asset)
  audioDialog.value?.close()
}

async function onAudioFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file && audioTrackId.value) await uploadAudio(audioTrackId.value, file)
  audioDialog.value?.close()
}

// パターンを選ぶ欄で選んだ
function choosePattern(select: HTMLSelectElement) {
  if (select.value) editPattern(select.value)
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
  void loadAudioAssets()
  window.addEventListener('keydown', onPadKey)
  window.addEventListener('keydown', onEditKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onPadKey)
  window.removeEventListener('keydown', onEditKey)
  dispose()
})

// 編集のキー。スペースで再生・停止、Delete/Backspace で選んだ Clip を消す、⌘/Ctrl+D で選んだ Clip を複製、
// Esc で Clip を選ぶのをやめる（Clip を選んでいなければ、範囲を選ぶのをやめる）。
// 文字を入力している欄・ボタンにいるとき（スペースでボタンが押されるため）と、ダイアログを開いているときは効かせない
function onEditKey(event: KeyboardEvent) {
  if (tab.value !== 'beats' || event.repeat || event.defaultPrevented) return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, select, textarea, button, [contenteditable="true"], dialog')) return
  if (event.key === ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault()
    void togglePlay()
    return
  }
  const clipId = selectedClipId.value
  if (!clipId && event.key === 'Escape' && selection.value) {
    void selectRange(null)
    return
  }
  if (!clipId || view.value !== 'arrangement') return
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    removeClip(clipId)
  } else if (event.key.toLowerCase() === 'd' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    duplicateClip(clipId)
  } else if (event.key === 'Escape') {
    selectClip(null)
  }
}

// 叩いたパッドを、少しのあいだ光らせる
const PAD_FLASH_MS = 120
const litPads = ref(new Set<string>())
const padTimers = new Map<string, number>()

function strike(rowIndex: number) {
  const row = editingRows.value[rowIndex]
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

// キーボードでパッドを叩く（パターン編集表示のときだけ）。文字を入力している欄では叩かない
function onPadKey(event: KeyboardEvent) {
  if (tab.value !== 'beats' || view.value !== 'pattern' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, select, textarea, [contenteditable="true"]')) return
  // 閉じている Track の行も、キーでは叩ける
  const rowIndex = PAD_KEYS.indexOf(event.key.toLowerCase())
  if (rowIndex < 0 || rowIndex >= editingRows.value.length) return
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

// ほかの画面で選んだビートを開く（もう開いていれば、そのまま）。
// 「ビートを作る」から来たら新しいビートにする。保存していない打ち込みがあれば、その続きを出す
const { wanted, fromProject, goBack } = useBeatVisit()
watch(wanted, (next) => {
  if (next === null) return
  wanted.value = null
  if (next.id === null) {
    if (!dirty.value) newBeat()
  } else if (beatId.value !== next.id) openBeat(next.id)
})

// ジャンルを選ぶと、パターンとアレンジがそのジャンルの見本に入れ替わる。やめたら選ぶ欄を元に戻す
function chooseGenre(select: HTMLSelectElement) {
  const ok =
    !dirty.value ||
    window.confirm(
      t({
        en: 'Choosing a genre replaces the patterns and arrangement with that genre’s example. Discard unsaved changes and continue?',
        ja: 'ジャンルを選ぶと、パターンとアレンジがそのジャンルの見本に入れ替わります。保存していない変更を捨てて進めますか？',
      }),
    )
  if (ok) setGenre(select.value as BeatGenre)
  else select.value = beat.value.genre ?? ''
}

function startNew() {
  if (canDiscard()) newBeat()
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
      current: view.value === 'pattern' && index === currentStep.value,
    },
  ]
}

function stepLabel(rowIndex: number, index: number): string {
  const row = editingRows.value[rowIndex]
  const bar = Math.floor(index / STEPS_PER_BAR) + 1
  const position = (index % STEPS_PER_BAR) + 1
  const step = row.steps[index]
  const state = step
    ? step.note
      ? t({ en: `on, pitch ${step.note}`, ja: `オン、高さ ${step.note}` })
      : t({ en: 'on', ja: 'オン' })
    : t({ en: 'off', ja: 'オフ' })
  const label = t(INSTRUMENTS[row.instrument].label)
  return t({ en: `${label}, bar ${bar}, step ${position} (${state})`, ja: `${label} ${bar}小節目の${position}マス目（${state}）` })
}

// 点いている音程のマスは、↑↓ キー（Shift で1オクターブ）で高さを変える
function onStepKey(event: KeyboardEvent, rowIndex: number, index: number) {
  const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
  const row = editingRows.value[rowIndex]
  if (direction === 0 || !row?.steps[index] || !isPitched(row.instrument)) return
  event.preventDefault()
  shiftPitch(rowIndex, index, direction * (event.shiftKey ? 12 : 1))
}

// 点いている音程のマスは、ホイールでも高さを変える。Ctrl/⌘ を押しているときは、Timeline の拡大・縮小に任せる
function onStepWheel(event: WheelEvent, rowIndex: number, index: number) {
  if (event.ctrlKey || event.metaKey) return
  const row = editingRows.value[rowIndex]
  if (!row?.steps[index] || !isPitched(row.instrument)) return
  event.preventDefault()
  if (event.deltaY !== 0) shiftPitch(rowIndex, index, event.deltaY < 0 ? 1 : -1)
}

// 再生ボタンは記号（▶ / ■）だけにして、何を鳴らすか・止めるかは、重ねたときの説明と読み上げで伝える
const playLabel = computed(() => {
  if (loadingSounds.value) return t({ en: 'Loading sounds…', ja: '音を読み込み中…' })
  if (playing.value) return t({ en: 'Stop (Space)', ja: '停止（スペース）' })
  if (view.value === 'pattern') return t({ en: 'Play the pattern (Space)', ja: 'パターンを再生（スペース）' })
  if (selection.value) return t({ en: 'Play the selected range (Space)', ja: '選んだ範囲を再生（スペース）' })
  return t({ en: 'Play the arrangement (Space)', ja: 'アレンジを再生（スペース）' })
})

// 書き出しの「〜を N 回くり返す」の、何をくり返すか
const exportTargetLabel = computed(() => {
  if (view.value === 'pattern') return t({ en: 'Repeat the pattern', ja: 'パターンを' })
  if (selection.value && selectionLabel.value) {
    const range = selectionLabel.value
    return t({ en: `Repeat ${range.en}`, ja: `${range.ja}を` })
  }
  return t({ en: 'Repeat the arrangement', ja: 'アレンジを' })
})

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

// 保存したビートの一覧の、ジャンル・テンポ・長さ・パターンと Track の数・更新日時の行
function beatMeta(item: BeatSummary): string {
  const parts = [
    `BPM ${item.bpm}`,
    formatTime(item.seconds),
    t({
      en: `${item.pattern_count} ${item.pattern_count === 1 ? 'pattern' : 'patterns'} / ${item.track_count} ${item.track_count === 1 ? 'track' : 'tracks'}`,
      ja: `パターン${item.pattern_count}・Track ${item.track_count}`,
    }),
    formatDate(item.updated_at),
  ]
  if (item.genre) parts.unshift(GENRES[item.genre].label)
  return parts.join(t({ en: ' · ', ja: '・' }))
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString(intl.value, { dateStyle: 'short', timeStyle: 'short' })
}
</script>

<template>
  <section class="beat-maker">
    <button type="button" class="button-quiet" @click="goBack">
      {{ fromProject ? t({ en: '‹ Back to the project', ja: '‹ 作品に戻る' }) : t({ en: '‹ Back to assets', ja: '‹ 素材に戻る' }) }}
    </button>
    <h2>Beat Editor</h2>

    <DraftNotice :resumed="draft.resumed.value" :edited="draft.edited" :disabled="saving" @start-over="startOver" />

    <!-- 打ち込みの部分は、ドラムマシンの本体のような1枚のパネルにまとめる。
         上に名前・テンポなどと再生・記録、表示の切り替えとパターンの操作を並べ、中央の Timeline で打ち込む・並べる -->
    <div class="beat-machine">
      <!-- 液晶の表示窓。名前・ジャンル・テンポ。パターン編集表示では、編集中のパターンの小節も -->
      <form class="beat-settings beat-display" @submit.prevent>
        <label class="beat-name">
          {{ t({ en: 'Name', ja: '名前' }) }}
          <input v-model="beat.name" type="text" maxlength="100" />
        </label>
        <label class="beat-genre">
          {{ t({ en: 'Genre', ja: 'ジャンル' }) }}
          <select :value="beat.genre ?? ''" @change="chooseGenre($event.target as HTMLSelectElement)">
            <option v-if="beat.genre === null" value="" disabled>{{ t({ en: 'Not selected', ja: '選んでいません' }) }}</option>
            <option v-for="genre in GENRE_IDS" :key="genre" :value="genre">{{ GENRES[genre].label }}</option>
          </select>
        </label>
        <label class="beat-bpm">
          {{ t({ en: 'Tempo (BPM)', ja: 'テンポ（BPM）' }) }}
          <input
            type="number"
            :min="MIN_BPM"
            :max="MAX_BPM"
            :value="beat.bpm"
            @change="setBpm(Number(($event.target as HTMLInputElement).value))"
          />
        </label>
        <label v-if="view === 'pattern' && editing" class="beat-bars">
          {{ t({ en: 'Pattern bars', ja: 'パターンの小節' }) }}
          <select :value="editing.bars" @change="setBars(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="bars in BAR_CHOICES" :key="bars" :value="bars">{{ t({ en: bars === 1 ? '1 bar' : `${bars} bars`, ja: `${bars}小節` }) }}</option>
          </select>
        </label>
        <p v-else class="beat-total-length">
          {{ t({ en: 'Length', ja: '長さ' }) }}
          <strong>{{ formatTime((lengthSteps * 60) / beat.bpm / STEPS_PER_BEAT) }}</strong>
        </p>
      </form>

      <div class="beat-transport">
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

      <!-- 表示の切り替え（アレンジ表示・パターン編集表示）と、パターンの操作 -->
      <div class="beat-view-bar">
        <div class="beat-view-switch" role="tablist" :aria-label="t({ en: 'View', ja: '表示' })">
          <button type="button" role="tab" :aria-selected="view === 'arrangement'" :class="{ selected: view === 'arrangement' }" @click="showArrangement">
            {{ t({ en: 'Arrangement', ja: 'アレンジ' }) }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="view === 'pattern'"
            :class="{ selected: view === 'pattern' }"
            :disabled="!editing"
            @click="editingId && editPattern(editingId)"
          >
            {{ t({ en: 'Pattern editor', ja: 'パターン編集' }) }}
          </button>
        </div>
        <label class="beat-pattern-pick">
          {{ t({ en: 'Pattern', ja: 'パターン' }) }}
          <select :value="editingId ?? ''" :disabled="beat.patterns.length === 0" @change="choosePattern($event.target as HTMLSelectElement)">
            <option v-if="beat.patterns.length === 0" value="" disabled>{{ t({ en: 'No patterns yet', ja: 'パターンがありません' }) }}</option>
            <optgroup v-for="track in beat.tracks" :key="track.id" :label="track.name">
              <option v-for="pattern in patternsOf(beat, track.id)" :key="pattern.id" :value="pattern.id">{{ pattern.name }}</option>
            </optgroup>
          </select>
        </label>
        <template v-if="editing">
          <label class="beat-pattern-name">
            <span class="visually-hidden">{{ t({ en: 'Pattern name', ja: 'パターンの名前' }) }}</span>
            <input
              type="text"
              maxlength="100"
              :value="editing.name"
              :aria-label="t({ en: 'Pattern name', ja: 'パターンの名前' })"
              :title="t({ en: 'Rename the pattern', ja: 'パターンの名前を変える' })"
              @change="
                renamePattern(editing.id, ($event.target as HTMLInputElement).value);
                ($event.target as HTMLInputElement).value = editing.name
              "
            />
          </label>
          <button
            type="button"
            class="button"
            :disabled="beat.patterns.length >= MAX_PATTERNS"
            :title="t({ en: 'Copy this pattern and place it at the end of its track', ja: 'このパターンを複製して、Track の後ろに置く' })"
            @click="duplicatePattern(editing.id)"
          >
            {{ t({ en: 'Duplicate', ja: '複製' }) }}
          </button>
          <button
            type="button"
            class="button"
            :title="t({ en: 'Place this pattern at the end of its track', ja: 'このパターンを Track の後ろに置く' })"
            @click="placePattern(editing.id)"
          >
            {{ t({ en: 'Place at end', ja: '後ろに置く' }) }}
          </button>
          <button type="button" class="button-quiet danger" @click="confirmRemovePattern(editing)">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
        </template>
      </div>

      <!-- アレンジ表示で選んでいる Clip の操作 -->
      <div v-if="view === 'arrangement' && selectedClip" class="beat-clip-bar" role="group" :aria-label="t({ en: 'Selected clip', ja: '選んでいる Clip' })">
        <span class="beat-clip-bar-name">
          {{ t({ en: 'Selected:', ja: '選んでいる Clip：' }) }}
          <strong>{{ selectedClip.pattern?.name ?? selectedClip.audioName }}</strong>
        </span>
        <button v-if="selectedClip.pattern" type="button" class="button" @click="editPattern(selectedClip.pattern.id)">
          {{ t({ en: 'Edit pattern', ja: 'パターンを編集' }) }}
        </button>
        <button type="button" class="button" :title="t({ en: 'Duplicate (⌘/Ctrl+D)', ja: '複製（⌘/Ctrl+D）' })" @click="duplicateClip(selectedClip.clip.id)">
          {{ t({ en: 'Duplicate', ja: '複製' }) }}
        </button>
        <button type="button" class="button-quiet danger" :title="t({ en: 'Delete (Delete key)', ja: '消す（Delete キー）' })" @click="removeClip(selectedClip.clip.id)">
          {{ t({ en: 'Delete', ja: '消す' }) }}
        </button>
        <span class="beat-clip-bar-hint">{{
          t({
            en: 'Drag to move (Alt/⌥ to copy), drag the right edge to resize. Snaps to beats; hold Shift for steps.',
            ja: 'ドラッグで移動（Alt/⌥ を押すと複製）、右端のドラッグで長さを変えます。拍に吸着し、Shift でマス単位。',
          })
        }}</span>
      </div>

      <!-- アレンジ表示で、目盛りをドラッグして選んだ範囲。再生と書き出しは、この範囲だけになる -->
      <div v-if="view === 'arrangement' && selection && selectionLabel" class="beat-range-bar" role="group" :aria-label="t({ en: 'Selected range', ja: '選んでいる範囲' })">
        <span>
          {{ t({ en: 'Selected range:', ja: '選んでいる範囲：' }) }}
          <strong>{{ t(selectionLabel) }}</strong>
          {{
            t({
              en: `(${(selection.length * stepSeconds(beat.bpm)).toFixed(1)} s)`,
              ja: `（${(selection.length * stepSeconds(beat.bpm)).toFixed(1)}秒）`,
            })
          }}
        </span>
        <button type="button" class="button" @click="openExport">{{ t({ en: 'Export this range', ja: 'この範囲を書き出す' }) }}</button>
        <button type="button" class="button-quiet" :title="t({ en: 'Esc also works', ja: 'Esc キーでも' })" @click="selectRange(null)">
          {{ t({ en: 'Clear selection', ja: '選ぶのをやめる' }) }}
        </button>
        <span class="beat-clip-bar-hint">{{
          t({
            en: 'Play and export use only this range.',
            ja: '再生と書き出しは、この範囲だけになります。',
          })
        }}</span>
      </div>

      <!-- 素材が消えた Audio Clip があるときの知らせ。保存の前に消してもらう -->
      <p v-if="missingClipIds.length > 0" class="beat-missing" role="status">
        {{
          t({
            en: `${missingClipIds.length} audio ${missingClipIds.length === 1 ? 'clip has' : 'clips have'} no asset and will not play. Remove ${missingClipIds.length === 1 ? 'it' : 'them'} before saving.`,
            ja: `素材の無い Audio Clip が${missingClipIds.length}個あります（鳴りません）。保存する前に消してください。`,
          })
        }}
        <button type="button" class="button-quiet inline danger" @click="removeMissingClips">
          {{ t({ en: 'Remove clips without assets', ja: '素材の無い Clip を消す' }) }}
        </button>
      </p>

      <!-- 中央の Timeline。アレンジ表示では、Track ごとに置いた Clip（パターン）を帯で並べる。
           パターン編集表示では、編集中のパターンの行を、そのパターンの Track の下に出して打ち込む -->
      <BeatTimeline
        class="beat-timeline-main"
        :total-bars="totalBars"
        :bpm="beat.bpm"
        :head-width="LANE_HEAD_WIDTH"
        :pattern-bars="view === 'pattern' && editing ? editing.bars : undefined"
        :playhead-step="playheadStep"
        :selectable="view === 'arrangement'"
        :selection="view === 'arrangement' ? selection : null"
        @seek="seek"
        @select="selectRange"
      >
        <!-- 再生・停止と記録は、Timeline の見出しの横に置く -->
        <template #toolbar>
          <div class="beat-transport">
            <button
              type="button"
              :class="['beat-play', { playing }]"
              :disabled="loadingSounds"
              :title="playLabel"
              :aria-label="playLabel"
              @click="togglePlay"
            >
              <span aria-hidden="true">{{ loadingSounds ? '…' : playing ? '■' : '▶' }}</span>
            </button>
            <button
              v-if="view === 'pattern'"
              type="button"
              :class="['beat-record', { on: recording }]"
              :aria-pressed="recording"
              :aria-label="t({ en: 'Record', ja: '記録' })"
              :title="t({ en: 'Record: turn on and hit the pads during playback to record hits on the nearest step', ja: '記録：点けて再生しながらパッドを叩くと、叩いたタイミングのマスに打ち込みます' })"
              @click="recording = !recording"
            >
              <span aria-hidden="true">●</span>
            </button>
          </div>
        </template>
        <template #lanes="{ pxPerBeat, gridStyle }">
          <template v-for="track in beat.tracks" :key="track.id">
            <!-- Track の見出しの行。開閉・名前・ミュート・ソロ・音量・追加・Track を消す -->
            <div
              :class="[
                'timeline-row',
                'beat-track-row',
                { muted: track.muted, collapsed: track.collapsed, editing: view === 'pattern' && track.id === editingTrack?.id },
              ]"
              role="group"
              :aria-label="t({ en: `Track ${track.name}`, ja: `Track ${track.name}` })"
            >
              <span class="timeline-head beat-track-head">
                <button
                  v-if="view === 'pattern' && track.id === editingTrack?.id"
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
                <span v-else class="beat-track-toggle-space" aria-hidden="true" />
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
                  v-if="view === 'arrangement'"
                  type="button"
                  :class="['beat-track-switch', 'play', { on: playing && playingTrackId === track.id }]"
                  :disabled="loadingSounds"
                  :title="
                    playing && playingTrackId === track.id
                      ? t({ en: 'Stop', ja: '停止' })
                      : t({ en: 'Play only this track (even if muted)', ja: 'この Track だけを再生（ミュートでも鳴らす）' })
                  "
                  :aria-label="
                    playing && playingTrackId === track.id
                      ? t({ en: `Stop ${track.name}`, ja: `${track.name}を停止` })
                      : t({ en: `Play only ${track.name}`, ja: `${track.name}だけを再生` })
                  "
                  @click="toggleTrackPlay(track.id)"
                >
                  <span aria-hidden="true">{{ playing && playingTrackId === track.id ? '■' : '▶' }}</span>
                </button>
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
                <!-- 編集中のパターンの Track では音（行）を足し、ほかでは新しいパターンを作って Track の後ろに置く -->
                <button
                  v-if="view === 'pattern' && track.id === editingTrack?.id"
                  type="button"
                  class="beat-track-add"
                  :aria-expanded="adding"
                  :disabled="editingRows.length >= MAX_ROWS"
                  :title="
                    editingRows.length >= MAX_ROWS
                      ? t({ en: `Up to ${MAX_ROWS} rows`, ja: `行は${MAX_ROWS}行までです` })
                      : t({ en: `Add a sound to ${editing?.name}`, ja: `${editing?.name}に音を追加` })
                  "
                  :aria-label="t({ en: `Add a sound to ${editing?.name}`, ja: `${editing?.name}に音を追加` })"
                  @click="adding = !adding"
                >
                  +
                </button>
                <button
                  v-else
                  type="button"
                  class="beat-track-add"
                  :disabled="beat.patterns.length >= MAX_PATTERNS"
                  :title="
                    beat.patterns.length >= MAX_PATTERNS
                      ? t({ en: `Up to ${MAX_PATTERNS} patterns`, ja: `パターンは${MAX_PATTERNS}個までです` })
                      : t({ en: `New pattern on ${track.name}`, ja: `${track.name}に新しいパターンを作る` })
                  "
                  :aria-label="t({ en: `New pattern on ${track.name}`, ja: `${track.name}に新しいパターンを作る` })"
                  @click="addPattern(track.id)"
                >
                  +
                </button>
                <button
                  type="button"
                  class="beat-track-add beat-track-audio"
                  :title="t({ en: `Place audio on ${track.name}`, ja: `${track.name}に音声を置く` })"
                  :aria-label="t({ en: `Place audio on ${track.name}`, ja: `${track.name}に音声を置く` })"
                  @click="openAudioDialog(track.id)"
                >
                  ♪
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
              <div
                class="timeline-lane beat-lane beat-track-lane"
                :style="gridStyle"
                :data-track-id="track.id"
                @pointerdown.self="selectClip(null)"
              >
                <!-- 編集中のパターンの Track を閉じているときは、中の行で点いているマスをまとめて薄く見せる -->
                <span v-if="view === 'pattern' && track.id === editingTrack?.id && track.collapsed && editing" class="beat-lane-rest" aria-hidden="true">
                  <span
                    v-for="position in patternHits(editing)"
                    :key="position"
                    class="beat-ghost"
                    :style="{ left: `${position * stepPx(pxPerBeat)}px`, width: `${stepPx(pxPerBeat)}px` }"
                  />
                </span>
                <span
                  v-else-if="view === 'pattern' && track.id === editingTrack?.id && editingRows.length === 0"
                  class="beat-track-empty"
                >
                  {{ t({ en: 'No sounds yet. Add one with +.', ja: 'まだ音がありません。＋で追加します。' }) }}
                </span>
                <!-- アレンジ表示と、パターン編集表示のほかの Track では、置いた Clip（パターン）を帯で出す -->
                <template v-else>
                  <BeatClipBand
                    v-for="item in placedClips(track)"
                    :key="item.clip.id"
                    :clip="item.clip"
                    :pattern="item.pattern"
                    :audio-name="item.audioName"
                    :missing="item.missing"
                    :selected="item.clip.id === selectedClipId"
                    :active="item.pattern !== null && item.pattern.id === editingId"
                    :px-per-beat="pxPerBeat"
                    @select="selectClip"
                    @open="editPattern"
                    @move="(clipId, trackId, start, copy) => moveClip(clipId, trackId ?? track.id, start, copy)"
                    @resize="resizeClip"
                  />
                  <span v-if="track.clips.length === 0" class="beat-track-empty">
                    {{ t({ en: 'No clips yet. Make a pattern with +.', ja: 'まだ Clip がありません。＋でパターンを作ります。' }) }}
                  </span>
                </template>
              </div>
            </div>

            <!-- 編集中のパターンの行（音）。パターン編集表示で、そのパターンの Track を開いているときだけ出す -->
            <template v-if="view === 'pattern' && editing && track.id === editingTrack?.id && !track.collapsed">
              <div
                v-for="(row, rowIndex) in editing.rows"
                :key="row.key"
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
                    :style="{ width: `${barsToPx(editing.bars, pxPerBeat)}px`, gridTemplateColumns: `repeat(${row.steps.length}, 1fr)` }"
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
                    :style="{ left: `${barsToPx(editing.bars, pxPerBeat)}px` }"
                    aria-hidden="true"
                  >
                    <span
                      v-for="position in repeatedSteps(row.steps, editing.bars, totalBars)"
                      :key="position"
                      :class="['beat-ghost', { pitched: isPitched(row.instrument) }]"
                      :style="{
                        left: `${(position - editing.bars * STEPS_PER_BAR) * stepPx(pxPerBeat)}px`,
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
                :disabled="beat.tracks.length >= MAX_TRACKS"
                :title="
                  beat.tracks.length >= MAX_TRACKS
                    ? t({ en: `Up to ${MAX_TRACKS} tracks`, ja: `Track は${MAX_TRACKS}個までです` })
                    : t({ en: 'Add track', ja: 'Track を追加' })
                "
                :aria-label="t({ en: 'Add track', ja: 'Track を追加' })"
                @click="addTrack()"
              >
                +
              </button>
              <span class="beat-add-label">{{
                beat.tracks.length >= MAX_TRACKS
                  ? t({ en: `Up to ${MAX_TRACKS} tracks.`, ja: `Track は${MAX_TRACKS}個までです。` })
                  : t({ en: 'Add track', ja: 'Track を追加' })
              }}</span>
            </span>
            <div class="timeline-lane beat-lane" :style="gridStyle" />
          </div>
        </template>

        <template #after="{ pxPerBeat }">
          <p v-if="view === 'pattern' && !stepsEditable(pxPerBeat)" class="note beat-zoom-note">
            {{ t({ en: 'Zoom in to enter steps.', ja: '拡大すると打ち込めます。' }) }}
          </p>
          <p v-if="view === 'arrangement'" class="note beat-zoom-note">
            {{
              t({
                en: 'Click a clip to edit its pattern. + on a track makes a new pattern there.',
                ja: 'Clip を押すと、そのパターンを編集できます。Track の＋で、その Track に新しいパターンを作ります。',
              })
            }}
          </p>
          <div
            v-if="view === 'pattern' && adding && editing && editingRows.length < MAX_ROWS"
            class="beat-add-choices"
            role="group"
            :aria-label="t({ en: `Sound to add to ${editing.name}`, ja: `${editing.name}に追加する音` })"
          >
            <span class="beat-add-choices-title">{{ t({ en: `Add to ${editing.name}:`, ja: `${editing.name}に追加：` }) }}</span>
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
      <button type="button" class="button-primary" :disabled="saving" @click="save()">
        {{
          saving
            ? t({ en: 'Saving…', ja: '保存中…' })
            : beatId
              ? t({ en: 'Save', ja: '上書き保存' })
              : t({ en: 'Save', ja: '保存' })
        }}
      </button>
      <button v-if="beatId" type="button" class="button" :disabled="saving" @click="save(true)">
        {{ t({ en: 'Save as new beat', ja: '別のビートとして保存' }) }}
      </button>
      <button type="button" class="button" @click="startNew">{{ t({ en: 'New beat', ja: '新しいビート' }) }}</button>
      <button type="button" class="button beat-export-open" @click="openExport">{{ t({ en: 'Export', ja: '出力' }) }}</button>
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
              {{ exportTargetLabel }}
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
              <small>{{
                view === 'pattern'
                  ? t({ en: 'Repeats the pattern and cuts off at the end, even mid-pattern', ja: 'パターンをくり返し、最後は途中でも切ります' })
                  : selection
                    ? t({ en: 'Repeats the range and cuts off at the end', ja: '範囲をくり返し、最後は途中でも切ります' })
                    : t({ en: 'Repeats the arrangement and cuts off at the end', ja: 'アレンジをくり返し、最後は途中でも切ります' })
              }}</small>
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
        <fieldset class="beat-format">
          <legend>{{ t({ en: 'Destination', ja: '書き出し先' }) }}</legend>
          <label class="check">
            <input v-model="exportDownload" type="checkbox" />
            <span>{{ t({ en: 'Download the file', ja: 'ファイルをダウンロードする' }) }}</span>
          </label>
          <label class="check">
            <input v-model="exportSaveAsset" type="checkbox" />
            <span>
              {{ t({ en: 'Save as an audio asset', ja: '音声の素材に保存する' }) }}
              <small>{{ t({ en: 'Use it as music in a project, or place it with ♪', ja: '作品の音楽にしたり、♪で Track に置いたりできます' }) }}</small>
            </span>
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
          <button type="button" class="button" :disabled="exporting" @click="closeExport">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
          <button type="submit" class="button-primary" :disabled="exporting || exportProblem !== ''">
            {{ exporting ? t({ en: 'Exporting…', ja: '書き出し中…' }) : t({ en: 'Export', ja: '書き出す' }) }}
          </button>
        </div>
      </form>
    </dialog>


    <!-- 音声の Clip を置くダイアログ。保存してある音声から選ぶか、その場でアップロードする -->
    <dialog ref="audioDialog" class="beat-export-dialog beat-audio-dialog" aria-labelledby="beat-audio-title" @click.self="audioDialog?.close()">
      <h3 id="beat-audio-title">{{ t({ en: `Place audio on ${audioTrackName}`, ja: `${audioTrackName}に音声を置く` }) }}</h3>
      <p class="hint">
        {{
          t({
            en: 'The audio is placed at the end of the track, as long as the audio.',
            ja: '選んだ音声を、Track の後ろに音声の長さで置きます。',
          })
        }}
      </p>
      <input ref="audioFile" class="visually-hidden" type="file" tabindex="-1" aria-hidden="true" :accept="ACCEPT_AUDIO" @change="onAudioFile" />
      <button type="button" class="button" @click="audioFile?.click()">
        {{ t({ en: 'Upload audio (MP3, WAV, M4A, AAC, OGG)', ja: '音声をアップロード（MP3・WAV・M4A・AAC・OGG）' }) }}
      </button>
      <AssetGrid v-if="audioTrackId" :key="audioDialogKey" kind="audio" @pick="chooseAudio" />
      <div class="beat-export-actions">
        <button type="button" class="button" @click="audioDialog?.close()">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
      </div>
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
        <button type="button" class="button-quiet" @click="openBeat(beat.id)">{{ t({ en: 'Open', ja: '開く' }) }}</button>
        <button type="button" class="button-quiet danger" @click="remove(beat.id, beat.name)">{{ t({ en: 'Delete', ja: '削除' }) }}</button>
      </li>
    </ul>
  </section>
</template>
