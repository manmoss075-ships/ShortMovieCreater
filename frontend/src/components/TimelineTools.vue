<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { MAX_ZOOM_PERCENT, MIN_ZOOM_PERCENT, timelineEnd, trackIdOfKey, TRANSITION_GROUPS, TRANSITION_LENGTHS, transitionLengthLabel } from '../modules/movie.ts'
import type { MovieTransition } from '../types/api.ts'
import AssetsIcon from './AssetsIcon.vue'

// タイムラインを開いているときの、道具の行。ボタンは記号だけにして、説明は重ねたときに出す
const emit = defineEmits<{ addSubtitle: []; fit: []; clear: [] }>()

const {
  videoClips,
  audioClips,
  subtitles,
  fixedTexts,
  selectedKey,
  selectedJoin,
  insertPlace,
  zoomPercent,
  remove,
  setTransition,
  setTransitionSeconds,
  splitWithTransition,
  splitAtPlayhead,
  zoom,
  setZoom,
} = useMovieEditor()
const { source, openSource, closeSource } = useEditorPanels()
const { t } = useLocale()

const empty = computed(() => timelineEnd(videoClips.value, audioClips.value, subtitles.value) === 0)

// ここから開いた一覧では、右クリックで決めた位置ではなく、いつもの位置（場面は最後、音声は再生位置）に足す
function toggleSource(list: 'media' | 'audio') {
  insertPlace.value = null
  if (source.value?.list === list) closeSource()
  else openSource(list)
}

function onClear() {
  moreMenu.value = null
  emit('clear')
}

// ✂ の横の ▾ で開く、切り替えの効果の一覧。開いている間は、ボタンの上に出す位置（画面の左下からの px）を持つ
const transitionButton = ref<HTMLButtonElement | null>(null)
const transitionMenuElement = ref<HTMLElement | null>(null)
const transitionMenu = ref<{ left: number; bottom: number } | null>(null)

function toggleTransitionMenu() {
  const button = transitionButton.value
  if (transitionMenu.value || !button) {
    transitionMenu.value = null
    return
  }
  const rect = button.getBoundingClientRect()
  transitionMenu.value = { left: rect.left, bottom: window.innerHeight - rect.top + 4 }
  menuLength.value = selectedJoin.value?.transitionSeconds ?? null
}

// ▾ の一覧で選んでいる切り替えの長さ（秒）。null は効果ごとの既定の長さ
const menuLength = ref<number | null>(null)

// 長さを選ぶ。つなぎ目を選んでいればすぐにその長さにする（一覧は開いたまま。続けて効果も選べる）
function chooseLength(seconds: number | null) {
  menuLength.value = seconds
  if (selectedJoin.value) setTransitionSeconds(selectedJoin.value.key, seconds)
}

// つなぎ目を選んでいればその効果を変え、選んでいなければ再生位置で分けて、選んだ長さで入れる
function chooseTransition(transition: MovieTransition) {
  if (selectedJoin.value) setTransition(selectedJoin.value.key, transition)
  else splitWithTransition(transition, menuLength.value)
  transitionMenu.value = null
}

// ⋯ で開くメニュー。開いている間は、ボタンの上に出す位置（画面の右下からの px）を持つ
const moreButton = ref<HTMLButtonElement | null>(null)
const moreMenuElement = ref<HTMLElement | null>(null)
const moreMenu = ref<{ right: number; bottom: number } | null>(null)

function toggleMoreMenu() {
  const button = moreButton.value
  if (moreMenu.value || !button) {
    moreMenu.value = null
    return
  }
  const rect = button.getBoundingClientRect()
  moreMenu.value = { right: window.innerWidth - rect.right, bottom: window.innerHeight - rect.top + 4 }
}

// 一覧・メニューの外を押したら閉じる
function onOutsidePointer(event: PointerEvent) {
  const target = event.target as Node
  if (!transitionMenuElement.value?.contains(target) && !transitionButton.value?.contains(target)) transitionMenu.value = null
  if (!moreMenuElement.value?.contains(target) && !moreButton.value?.contains(target)) moreMenu.value = null
}

// 倍率の欄に入れた % で Timeline を拡大・縮小する。範囲の外なら端に収め、欄も収めた値に戻す
function onZoomInput(event: Event) {
  const input = event.target as HTMLInputElement
  setZoom(input.valueAsNumber)
  input.value = String(zoomPercent.value)
}

// Esc で、開いているメニューを閉じる。選ぶのをやめる動きより先に受け取る
function onMenuKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || (!transitionMenu.value && !moreMenu.value)) return
  event.preventDefault()
  transitionMenu.value = null
  moreMenu.value = null
}

onMounted(() => {
  window.addEventListener('keydown', onMenuKey, true)
  window.addEventListener('pointerdown', onOutsidePointer)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onMenuKey, true)
  window.removeEventListener('pointerdown', onOutsidePointer)
})
</script>

<template>
  <div class="movie-toolbar" role="toolbar" :aria-label="t({ en: 'Timeline tools', ja: 'タイムラインの操作' })">
    <!-- 足すものの一覧を開く。映像（できあがった動画・素材の画像・動画）と音声（素材の音声・ビート） -->
    <button
      type="button"
      :class="['button-icon', 'movie-source-button', { selected: source?.list === 'media' }]"
      :title="t({ en: 'Videos & images', ja: '動画・画像' })"
      :aria-label="t({ en: 'Videos & images', ja: '動画・画像' })"
      :aria-pressed="source?.list === 'media'"
      @click="toggleSource('media')"
    >
      <AssetsIcon :size="18" />
    </button>
    <button
      type="button"
      :class="['button-icon', 'movie-source-button', { selected: source?.list === 'audio' }]"
      :title="t({ en: 'Audio & beats', ja: '音声・ビート' })"
      :aria-label="t({ en: 'Audio & beats', ja: '音声・ビート' })"
      :aria-pressed="source?.list === 'audio'"
      @click="toggleSource('audio')"
    >
      <span aria-hidden="true">♪</span>
    </button>
    <!-- ✂ は再生位置で分ける。▾ は切り替えの効果の一覧を開く（分けて入れる。つなぎ目を選んでいればその効果を変える） -->
    <span class="movie-split">
      <button
        type="button"
        class="button-icon"
        :title="t({ en: 'Split the video at the playhead (S)', ja: '再生位置で映像を分ける（S）' })"
        :aria-label="t({ en: 'Split at the playhead', ja: '再生位置で分ける' })"
        :disabled="videoClips.length === 0"
        @click="splitAtPlayhead"
      >
        <span aria-hidden="true">✂</span>
      </button>
      <button
        ref="transitionButton"
        type="button"
        class="button-icon movie-split-more"
        :title="
          selectedJoin
            ? t({ en: 'Transition at the selected join', ja: '選んでいるつなぎ目の切り替え' })
            : t({ en: 'Split at the playhead with a transition', ja: '再生位置で分けて、切り替えを入れる' })
        "
        :aria-label="t({ en: 'Transitions', ja: '切り替えの効果' })"
        aria-haspopup="menu"
        :aria-expanded="transitionMenu !== null"
        :disabled="videoClips.length === 0"
        @click="toggleTransitionMenu"
      >
        <span aria-hidden="true">▾</span>
      </button>
    </span>
    <div
      v-if="transitionMenu"
      ref="transitionMenuElement"
      class="movie-transition-menu"
      role="menu"
      :style="{
        left: `${transitionMenu.left}px`,
        bottom: `${transitionMenu.bottom}px`,
        // ヘッダーの下に隠れない高さまでにし、入りきらない分は中でスクロールする
        maxHeight: `calc(100vh - ${transitionMenu.bottom}px - var(--header-height) - 0.5rem)`,
      }"
    >
      <p class="movie-transition-menu-title">
        {{
          selectedJoin
            ? t({ en: 'Transition at this join', ja: 'このつなぎ目の切り替え' })
            : t({ en: 'Split here with a transition', ja: '分けて切り替えを入れる' })
        }}
      </p>
      <!-- 切り替えの長さ。分けて入れるときは、先に長さを選んでから効果を選ぶ -->
      <div class="movie-transition-lengths" role="group" :aria-label="t({ en: 'Length', ja: '長さ' })">
        <span class="movie-transition-menu-title">{{ t({ en: 'Length', ja: '長さ' }) }}</span>
        <span class="movie-transition-length-options">
          <button
            v-for="length in TRANSITION_LENGTHS"
            :key="length ?? 'standard'"
            type="button"
            role="menuitemradio"
            :aria-checked="menuLength === length"
            :class="['button-quiet', { current: menuLength === length }]"
            :disabled="selectedJoin?.transition === 'none'"
            @click="chooseLength(length)"
          >
            {{ t(transitionLengthLabel(length, selectedJoin?.transition ?? null)) }}
          </button>
        </span>
      </div>
      <p class="movie-transition-menu-title">{{ t({ en: 'Effect', ja: '効果' }) }}</p>
      <template v-for="group in TRANSITION_GROUPS" :key="group.label.en">
        <!-- 分けて入れるときは、効果なし（カット）は ✂ と同じなので出さない -->
        <template v-for="option in group.options" :key="option.value">
          <button
            v-if="selectedJoin || option.value !== 'none'"
            type="button"
            role="menuitemradio"
            :aria-checked="selectedJoin?.transition === option.value"
            :class="['button-quiet', { current: selectedJoin?.transition === option.value }]"
            @click="chooseTransition(option.value)"
          >
            {{ t(option.label) }}
          </button>
        </template>
      </template>
    </div>
    <!-- ✎ は再生位置に字幕を入れる -->
    <button
      type="button"
      class="button-icon"
      :title="t({ en: 'Add a subtitle at the playhead (T)', ja: '再生位置に字幕を入れる（T）' })"
      :aria-label="t({ en: 'Add a subtitle', ja: '字幕を入れる' })"
      @click="emit('addSubtitle')"
    >
      <span aria-hidden="true">✎</span>
    </button>
    <button
      type="button"
      class="button-icon"
      :title="t({ en: 'Remove the selected clip (Delete)', ja: '選んだクリップを外す（Delete）' })"
      :aria-label="t({ en: 'Remove the selected clip', ja: '選んだクリップを外す' })"
      :disabled="!selectedKey || trackIdOfKey(selectedKey) !== null"
      @click="selectedKey && remove(selectedKey)"
    >
      <span aria-hidden="true">🗑</span>
    </button>
    <span class="movie-toolbar-gap" />
    <button
      type="button"
      class="button-icon"
      :disabled="empty"
      :title="t({ en: 'Fit the whole timeline', ja: '全体を表示' })"
      :aria-label="t({ en: 'Fit the whole timeline', ja: '全体を表示' })"
      @click="emit('fit')"
    >
      <span aria-hidden="true">⟷</span>
    </button>
    <button
      type="button"
      class="button-icon"
      :disabled="zoomPercent <= MIN_ZOOM_PERCENT"
      :title="t({ en: 'Zoom out', ja: '縮小' })"
      :aria-label="t({ en: 'Zoom out', ja: '縮小' })"
      @click="zoom(-1)"
    >
      −
    </button>
    <label class="movie-zoom" :title="t({ en: 'Timeline zoom (100% by default)', ja: 'Timeline の倍率（既定は100%）' })">
      <input
        type="number"
        :min="MIN_ZOOM_PERCENT"
        :max="MAX_ZOOM_PERCENT"
        step="1"
        :value="zoomPercent"
        :aria-label="t({ en: 'Zoom (%)', ja: '倍率（%）' })"
        @change="onZoomInput"
      />
      %
    </label>
    <button
      type="button"
      class="button-icon"
      :disabled="zoomPercent >= MAX_ZOOM_PERCENT"
      :title="t({ en: 'Zoom in', ja: '拡大' })"
      :aria-label="t({ en: 'Zoom in', ja: '拡大' })"
      @click="zoom(1)"
    >
      +
    </button>
    <!-- ⋯ のメニュー。まとめて消す「全体をクリア」は、押し間違えないようここにしまう -->
    <button
      ref="moreButton"
      type="button"
      class="button-icon movie-more-button"
      :title="t({ en: 'More', ja: 'その他' })"
      :aria-label="t({ en: 'More', ja: 'その他' })"
      aria-haspopup="menu"
      :aria-expanded="moreMenu !== null"
      @click="toggleMoreMenu"
    >
      <span aria-hidden="true">⋯</span>
    </button>
    <div
      v-if="moreMenu"
      ref="moreMenuElement"
      class="movie-transition-menu movie-more-menu"
      role="menu"
      :style="{ right: `${moreMenu.right}px`, bottom: `${moreMenu.bottom}px` }"
    >
      <button
        type="button"
        role="menuitem"
        class="button-quiet danger"
        :disabled="empty && fixedTexts.length === 0"
        @click="onClear"
      >
        {{ t({ en: 'Clear the whole timeline', ja: 'タイムライン全体をクリア' }) }}
      </button>
    </div>
  </div>
</template>
