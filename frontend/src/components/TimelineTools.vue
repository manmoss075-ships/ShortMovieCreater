<script setup lang="ts">
import { computed, ref } from 'vue'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { MAX_ZOOM_PERCENT, MIN_ZOOM_PERCENT, timelineEnd, trackIdOfKey, TRANSITION_GROUPS, TRANSITION_LENGTHS, transitionLengthLabel } from '../modules/movie.ts'
import type { MovieTransition } from '../types/api.ts'
import AppMenu from './AppMenu.vue'
import IconButton from './IconButton.vue'
import MenuItem from './MenuItem.vue'

// タイムラインを開いているときの、道具の行。ボタンは記号だけにして、名前とキーは触れたときに出す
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
  moreOpen.value = false
  emit('clear')
}

// はさみの横の下向きの矢印で開く、切り替えの効果の一覧
const transitionButton = ref<InstanceType<typeof IconButton> | null>(null)
const transitionsOpen = ref(false)

function toggleTransitions() {
  transitionsOpen.value = !transitionsOpen.value
  menuLength.value = selectedJoin.value?.transitionSeconds ?? null
}

// 切り替えの一覧で選んでいる切り替えの長さ（秒）。null は効果ごとの既定の長さ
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
  transitionsOpen.value = false
}

// 「その他」のメニュー
const moreButton = ref<InstanceType<typeof IconButton> | null>(null)
const moreOpen = ref(false)

// 倍率の欄に入れた % で Timeline を拡大・縮小する。範囲の外なら端に収め、欄も収めた値に戻す
function onZoomInput(event: Event) {
  const input = event.target as HTMLInputElement
  setZoom(input.valueAsNumber)
  input.value = String(zoomPercent.value)
}
</script>

<template>
  <div class="movie-toolbar" role="toolbar" :aria-label="t({ en: 'Timeline tools', ja: 'タイムラインの操作' })">
    <!-- 足すものの一覧を開く。映像（できあがった動画・素材の画像・動画）と音声（素材の音声・ビート） -->
    <IconButton
      icon="film"
      :label="{ en: 'Videos & images', ja: '動画・画像' }"
      :class="{ selected: source?.list === 'media' }"
      :aria-pressed="source?.list === 'media'"
      @click="toggleSource('media')"
    />
    <IconButton
      icon="music"
      :label="{ en: 'Audio & beats', ja: '音声・ビート' }"
      :class="{ selected: source?.list === 'audio' }"
      :aria-pressed="source?.list === 'audio'"
      @click="toggleSource('audio')"
    />
    <!-- はさみは再生位置で分ける。横の矢印は切り替えの効果の一覧を開く（分けて入れる。つなぎ目を選んでいればその効果を変える） -->
    <span class="movie-split">
      <IconButton icon="scissors" :label="{ en: 'Split at the playhead', ja: '再生位置で分ける' }" shortcut="S" :disabled="videoClips.length === 0" @click="splitAtPlayhead" />
      <IconButton
        ref="transitionButton"
        class="movie-split-more"
        icon="chevron-down"
        :size="16"
        :label="{ en: 'Transitions', ja: '切り替えの効果' }"
        :detail="
          selectedJoin
            ? { en: 'Change the transition at the selected join', ja: '選んでいるつなぎ目の切り替えを変える' }
            : { en: 'Split at the playhead with a transition', ja: '再生位置で分けて、切り替えを入れる' }
        "
        aria-haspopup="menu"
        :aria-expanded="transitionsOpen"
        :disabled="videoClips.length === 0"
        @click="toggleTransitions"
      />
    </span>
    <AppMenu v-if="transitionsOpen" :label="{ en: 'Transitions', ja: '切り替えの効果' }" :anchor="transitionButton?.element" @close="transitionsOpen = false">
      <p class="menu-title">
        {{
          selectedJoin
            ? t({ en: 'Transition at this join', ja: 'このつなぎ目の切り替え' })
            : t({ en: 'Split here with a transition', ja: '分けて切り替えを入れる' })
        }}
      </p>
      <!-- 切り替えの長さ。分けて入れるときは、先に長さを選んでから効果を選ぶ -->
      <p class="menu-title">{{ t({ en: 'Length', ja: '長さ' }) }}</p>
      <div class="movie-transition-lengths" role="group" :aria-label="t({ en: 'Length', ja: '長さ' })">
        <MenuItem
          v-for="length in TRANSITION_LENGTHS"
          :key="length ?? 'standard'"
          :label="transitionLengthLabel(length, selectedJoin?.transition ?? null)"
          :checked="menuLength === length"
          :disabled="selectedJoin?.transition === 'none'"
          @click="chooseLength(length)"
        />
      </div>
      <hr />
      <p class="menu-title">{{ t({ en: 'Effect', ja: '効果' }) }}</p>
      <template v-for="group in TRANSITION_GROUPS" :key="group.label.en">
        <!-- 分けて入れるときは、効果なし（カット）は「分ける」と同じなので出さない -->
        <template v-for="option in group.options" :key="option.value">
          <MenuItem
            v-if="selectedJoin || option.value !== 'none'"
            :label="option.label"
            :checked="selectedJoin?.transition === option.value"
            @click="chooseTransition(option.value)"
          />
        </template>
      </template>
    </AppMenu>
    <IconButton icon="type" :label="{ en: 'Add a subtitle at the playhead', ja: '再生位置に字幕を入れる' }" shortcut="T" @click="emit('addSubtitle')" />
    <IconButton
      icon="trash-2"
      :label="{ en: 'Remove the selected clip', ja: '選んだクリップを外す' }"
      shortcut="Delete"
      :disabled="!selectedKey || trackIdOfKey(selectedKey) !== null"
      @click="selectedKey && remove(selectedKey)"
    />
    <span class="movie-toolbar-gap" />
    <IconButton icon="maximize-2" :label="{ en: 'Fit the whole timeline', ja: '全体を表示' }" :disabled="empty" @click="emit('fit')" />
    <IconButton icon="zoom-out" :label="{ en: 'Zoom out', ja: '縮小' }" :disabled="zoomPercent <= MIN_ZOOM_PERCENT" @click="zoom(-1)" />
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
    <IconButton icon="zoom-in" :label="{ en: 'Zoom in', ja: '拡大' }" :disabled="zoomPercent >= MAX_ZOOM_PERCENT" @click="zoom(1)" />
    <!-- まとめて消す「全体をクリア」は、押し間違えないようここにしまう -->
    <IconButton ref="moreButton" icon="ellipsis" :label="{ en: 'More', ja: 'その他' }" aria-haspopup="menu" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen" />
    <AppMenu v-if="moreOpen" :label="{ en: 'More', ja: 'その他' }" :anchor="moreButton?.element" align="end" @close="moreOpen = false">
      <MenuItem icon="trash-2" danger :label="{ en: 'Clear the whole timeline', ja: 'タイムライン全体をクリア' }" :disabled="empty && fixedTexts.length === 0" @click="onClear" />
    </AppMenu>
  </div>
</template>
