<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import type { MoviePreview } from '../composables/useMoviePreview.ts'
import { usePanelResize } from '../composables/usePanelResize.ts'
import type { DragItem } from '../modules/dragItem.ts'
import { canSplitAt, fitZoomPercent, formatClock, joinAt, timelineEnd } from '../modules/movie.ts'
import type { MovieTransition } from '../types/api.ts'
import MovieContextMenu from './MovieContextMenu.vue'
import MovieTimeline from './MovieTimeline.vue'
import OverviewStrip from './OverviewStrip.vue'
import TimelineTools from './TimelineTools.vue'

// 編集の画面の下。再生・時刻・全体の帯。「タイムラインを開く」で、帯の代わりに道具の行を出し、その下にタイムラインを開く
const props = defineProps<{ preview: MoviePreview; canMake: boolean }>()
const emit = defineEmits<{
  // 字幕を入れて、文字の欄に移る
  addSubtitle: [at?: number, track?: string]
  editSubtitle: [key: string]
  clear: []
  make: []
}>()

const {
  videoClips,
  audioClips,
  subtitles,
  subtitleTracks,
  originalVolume,
  selectedKey,
  addedKey,
  missingUrls,
  insertPlace,
  playhead,
  pxPerSecond,
  total,
  seek,
  select,
  updateVideo,
  updateAudio,
  updateSubtitle,
  moveVideo,
  remove,
  addSubtitleTrack,
  setTransition,
  splitWithTransition,
  splitAtPlayhead,
  setZoom,
  addAsset,
  addCandidateById,
  addBeat,
  uploadFiles,
} = useMovieEditor()
const { timelineOpen, setTimelineOpen, openSource } = useEditorPanels()
const { t } = useLocale()

const panel = ref<HTMLElement | null>(null)
// 上の縁を上下に引っ張って変えた高さ。閉じているあいだは使わない
const resize = usePanelResize(panel)

// 中身の終わりまでが一度に見える倍率にして、頭から見せる
const timeline = ref<InstanceType<typeof MovieTimeline> | null>(null)
const contentEnd = computed(() => timelineEnd(videoClips.value, audioClips.value, subtitles.value))

async function showAll() {
  await nextTick()
  if (!timeline.value) return
  setZoom(fitZoomPercent(contentEnd.value, timeline.value.viewWidth()))
  timeline.value.scrollToStart()
}

// 落とされたもの（一覧の項目か、ファイル）を、落とした位置に足す
async function onDrop(seconds: number, item: DragItem | null, files: File[]) {
  const place = { at: seconds }
  if (item?.type === 'asset') await addAsset(item.asset, place)
  else if (item?.type === 'video') await addCandidateById(item.videoId, place)
  else if (item?.type === 'beat') await addBeat(item.beatId, place)
  else if (files.length > 0) await uploadFiles(files, place)
}

// ---- 右クリックのメニュー

// 開いているメニュー。押した位置（秒）と画面の位置、押したクリップのキー、押した字幕の段の id。閉じていれば null
const contextMenu = ref<{ seconds: number; x: number; y: number; clipKey: string | null; trackId: string | null } | null>(null)
defineExpose({ menuOpen: () => contextMenu.value !== null })
// メニューを開いた位置がつなぎ目の上なら、その後ろのクリップ
const contextJoin = computed(() => (contextMenu.value ? joinAt(videoClips.value, contextMenu.value.seconds) : null))

function onContext(seconds: number, clipKey: string | null, x: number, y: number, trackId: string | null) {
  seek(seconds)
  if (clipKey) select(clipKey)
  contextMenu.value = { seconds: playhead.value, x, y, clipKey, trackId }
}

// 足すものの一覧を開いて、選んだものをメニューを開いた位置に足すようにする
function onContextInsert(list: 'media' | 'audio') {
  if (!contextMenu.value) return
  const at = contextMenu.value.seconds
  insertPlace.value = list === 'media' ? { at, split: true } : { at }
  openSource(list)
}

function onContextTransition(transition: MovieTransition) {
  if (contextJoin.value) setTransition(contextJoin.value.key, transition)
  else splitWithTransition(transition)
}

function onContextRemove() {
  if (contextMenu.value?.clipKey) remove(contextMenu.value.clipKey)
}

// 字幕の段の空いたところで開いたならその段に、ほかのところなら空いている段に入れる
function onContextAddSubtitle() {
  if (!contextMenu.value) return
  const { seconds, clipKey, trackId } = contextMenu.value
  emit('addSubtitle', seconds, clipKey ? undefined : (trackId ?? undefined))
}

function onContextPlay() {
  if (!props.preview.playing.value) props.preview.toggle()
}
</script>

<template>
  <div
    ref="panel"
    :class="['movie-bottom-panel', { open: timelineOpen }]"
    :style="timelineOpen && resize.height.value !== null ? { height: `${resize.height.value}px`, maxHeight: 'none' } : undefined"
  >
    <!-- 上の縁のつまみ。上に引っ張ると大きく、下に引っ張ると小さくなる。ダブルクリックで中身に合わせた高さに戻す -->
    <div
      v-if="timelineOpen"
      class="movie-panel-resizer"
      role="separator"
      aria-orientation="horizontal"
      :title="t({ en: 'Drag to resize (double-click to reset)', ja: 'ドラッグで高さを変える（ダブルクリックで戻す）' })"
      @pointerdown="resize.start"
      @dblclick="resize.reset"
    />
    <div class="editor-playbar">
      <button
        type="button"
        class="movie-play"
        :title="preview.playing.value ? t({ en: 'Stop (Space)', ja: '停止（スペース）' }) : t({ en: 'Play (Space)', ja: '再生（スペース）' })"
        :aria-label="preview.playing.value ? t({ en: 'Stop', ja: '停止' }) : t({ en: 'Play', ja: '再生' })"
        @click="preview.toggle()"
      >
        <span aria-hidden="true">{{ preview.playing.value ? '■' : '▶' }}</span>
      </button>
      <span class="movie-time">{{ formatClock(playhead, timelineOpen) }} / {{ formatClock(total, timelineOpen) }}</span>
      <TimelineTools v-if="timelineOpen" @add-subtitle="emit('addSubtitle')" @fit="showAll" @clear="emit('clear')" />
      <OverviewStrip v-else />
      <button type="button" class="quiet-button timeline-toggle" :aria-expanded="timelineOpen" @click="setTimelineOpen(!timelineOpen)">
        {{ timelineOpen ? t({ en: 'Close timeline', ja: 'タイムラインを閉じる' }) : t({ en: 'Open timeline', ja: 'タイムラインを開く' }) }}
      </button>
    </div>
    <MovieTimeline
      v-if="timelineOpen"
      ref="timeline"
      :video-clips="videoClips"
      :audio-clips="audioClips"
      :subtitles="subtitles"
      :subtitle-tracks="subtitleTracks"
      :px-per-second="pxPerSecond"
      :playhead="playhead"
      v-model:original-volume="originalVolume"
      :selected-key="selectedKey"
      :added-key="addedKey"
      :missing-urls="missingUrls"
      @seek="seek"
      @select="select"
      @update-video="updateVideo"
      @update-audio="updateAudio"
      @update-subtitle="updateSubtitle"
      @move-video="moveVideo"
      @drop="onDrop"
      @context="onContext"
      @add-subtitle="(at, track) => emit('addSubtitle', at, track)"
      @edit-subtitle="emit('editSubtitle', $event)"
      @add-track="addSubtitleTrack"
    />
    <!-- パネルやヘッダーに隠れないよう、ページのいちばん上に出す -->
    <Teleport to="body">
      <MovieContextMenu
        v-if="contextMenu"
        :x="contextMenu.x"
        :y="contextMenu.y"
        :seconds="contextMenu.seconds"
        :can-split="canSplitAt(videoClips, contextMenu.seconds)"
        :join-transition="contextJoin?.transition ?? null"
        :on-clip="contextMenu.clipKey !== null"
        :can-make="canMake"
        @play="onContextPlay"
        @insert-video="onContextInsert('media')"
        @place-audio="onContextInsert('audio')"
        @add-subtitle="onContextAddSubtitle"
        @split="splitAtPlayhead"
        @transition="onContextTransition"
        @remove="onContextRemove"
        @make="emit('make')"
        @close="contextMenu = null"
      />
    </Teleport>
  </div>
</template>
