<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useClipFraming } from '../composables/useClipFraming.ts'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useFitScale } from '../composables/useFitScale.ts'
import { useLayoutInfo } from '../composables/useLayoutInfo.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import type { MoviePreview } from '../composables/useMoviePreview.ts'
import { useSelectedText } from '../composables/useSelectedText.ts'
import { useTextDrag } from '../composables/useTextDrag.ts'
import { type CaptionPosition, fixedKey, fixedTextPlace, type FixedTextRole, MOVIE_CANVAS, subtitlesAt } from '../modules/movie.ts'
import { captionDefaultCss, captionTextBox, placedCss, regionCss } from '../modules/stageText.ts'
import { placeOf, type StageText } from '../modules/textLook.ts'
import StageTextView from './StageText.vue'
import StageTextTools from './StageTextTools.vue'

// 編集の画面の真ん中。できあがる動画のプレビュー。
// 文字を押すと選び、もう一度押すとその場で打ち直し、掴むと動く。文字の無いところを押すと、映っている場面を選ぶ
const props = defineProps<{ preview: MoviePreview; onEditWheel: () => void }>()

const { videoClips, subtitles, subtitleTracks, fixedTexts, orientation, playhead, selectedKey, select, updateVideo } = useMovieEditor()
const { text: selectedText, change } = useSelectedText()
const { info } = useLayoutInfo()
const { openSource } = useEditorPanels()
const { t } = useLocale()

const framing = useClipFraming(props.preview.current, orientation, updateVideo, select)
const canvas = computed(() => MOVIE_CANVAS[orientation.value])

// プレビューの枠と、その幅（px）。文字は、できあがる動画と同じ大きさの面に置いて、面ごと縮める
const frame = ref<HTMLElement | null>(null)
const frameWidth = useFitScale(frame, 1)

function onPreviewWheel(event: WheelEvent) {
  props.onEditWheel()
  framing.onWheel(event)
}

// ファイルが無いなど、映像の要素が無いところを押したとき
function onFrameDown(event: PointerEvent) {
  if (event.button === 0) select(props.preview.current.value?.clip.key ?? null)
}

// ---- 文字

// その場で打ち直している文字の key
const editingKey = ref<string | null>(null)

const captions = computed<StageText[]>(() => {
  const shown: StageText[] = subtitlesAt(subtitles.value, subtitleTracks.value, playhead.value).map(({ clip, track }) => ({
    kind: 'subtitle',
    key: clip.key,
    subtitle: clip,
    track,
  }))
  // 打ち直している途中で文字が空になっても、欄を残す
  const text = selectedText.value
  const emptied = text?.kind === 'subtitle' && text.key === editingKey.value && !shown.some(({ key }) => key === text.key)
  return emptied ? [...shown, text] : shown
})
const captionBox = computed(() => captionTextBox(orientation.value))

function captionCss(text: StageText): Record<string, string> {
  const position = placeOf(text) ?? (text.kind === 'subtitle' ? text.track.position : null)
  return position ? placedCss(position, orientation.value) : captionDefaultCss(orientation.value)
}

// ずっと出す文字。選んでいる間は、まだ文字が無くても、どこに出るかが分かるよう薄く出す
const fixed = computed<StageText[]>(() =>
  fixedTexts.value
    .map((item) => ({ kind: item.role, key: fixedKey(item.role), fixed: item }) as StageText)
    .filter((text) => text.kind !== 'subtitle' && (text.fixed.text.trim() !== '' || text.key === selectedKey.value)),
)
const placedFixed = computed(() => fixed.value.filter((text) => placeOf(text) !== null))
// 場所を決めていないものは、決まった範囲に並べる。タイトルとアーティスト名は同じ範囲で、
// 片方だけ場所を決めても、もう片方が動かないよう、その分の場所は空けておく
const regions = computed(() => {
  const styles = info.value
  if (!styles) return []
  const groups: { role: FixedTextRole; texts: StageText[] }[] = [
    { role: 'title', texts: fixed.value.filter((text) => text.kind === 'title' || text.kind === 'artist') },
    { role: 'bottom', texts: fixed.value.filter((text) => text.kind === 'bottom') },
  ]
  return groups
    .filter(({ texts }) => texts.some((text) => placeOf(text) === null))
    .map(({ role, texts }) => ({ role, texts, place: fixedTextPlace(role, orientation.value, styles) }))
})

const drag = useTextDrag()
watch(selectedKey, (key) => {
  if (key !== editingKey.value) editingKey.value = null
})

// 押すと選ぶ。選んである文字を、動かさずにもう一度押したら打ち直す
function onPress(text: StageText, event: PointerEvent, element: HTMLElement) {
  if (event.button !== 0 || !frame.value) return
  const again = selectedKey.value === text.key
  select(text.key)
  const move = (position: CaptionPosition) => change({ position })
  drag.start(event, element, frame.value, move, () => {
    if (again) editingKey.value = text.key
  })
}

// ---- 小さな道具の位置

const stage = ref<HTMLElement | null>(null)
const tools = ref<HTMLElement | null>(null)
const toolsAt = ref<{ left: number; top: number } | null>(null)
// 選んだ文字と道具の間（px）
const TOOLS_GAP = 10

// 選んだ文字のすぐ上に置く。上に入らなければ下に、左右ははみ出さないところまで寄せる
function placeTools() {
  const key = selectedText.value?.key
  const element = key === undefined ? null : stage.value?.querySelector<HTMLElement>(`[data-text-key="${CSS.escape(key)}"]`)
  const area = stage.value?.getBoundingClientRect()
  if (!element || !area || !tools.value) {
    if (toolsAt.value) toolsAt.value = null
    return
  }
  const box = element.getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = tools.value
  const above = box.top - area.top - height - TOOLS_GAP
  const below = box.bottom - area.top + TOOLS_GAP
  const top = Math.round(above >= 0 ? above : Math.min(below, area.height - height))
  const left = Math.round(Math.min(Math.max((box.left + box.right) / 2 - area.left - width / 2, 4), Math.max(area.width - width - 4, 4)))
  if (toolsAt.value?.left !== left || toolsAt.value.top !== top) toolsAt.value = { left, top }
}
watch([selectedText, playhead, frameWidth, info, orientation, editingKey], placeTools, { flush: 'post' })
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(placeTools)
  if (stage.value) observer.observe(stage.value)
  // 書体を読み終えると、文字の幅が変わる
  void document.fonts?.ready.then(placeTools)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <!-- 枠の外の空いたところを押すと、選ぶのをやめる -->
  <div ref="stage" class="editor-stage" @pointerdown.self="select(null)">
    <div :class="['movie-preview', orientation]">
      <div ref="frame" class="movie-preview-frame" @pointerdown.self="onFrameDown">
        <!-- 動画も写真も、掴んで動かすと映す位置が、ホイールで拡大率が変わる -->
        <video
          v-show="preview.current.value && !preview.imageUrl.value && !preview.missing.value"
          :ref="(element) => (preview.video.value = element as HTMLVideoElement | null)"
          class="movie-preview-media"
          :style="framing.mediaStyle.value"
          :title="t({ en: 'Drag to choose what to show; scroll to zoom', ja: '掴んで動かすと映す位置を、ホイールで拡大・縮小を変えられます' })"
          playsinline
          preload="auto"
          @loadedmetadata="framing.onVideoLoad"
          @pointerdown="framing.onPointerDown"
          @pointermove="framing.onPointerMove"
          @pointerup="framing.onPointerUp"
          @pointercancel="framing.onPointerUp"
          @wheel="onPreviewWheel"
        />
        <img
          v-if="preview.imageUrl.value"
          class="movie-preview-media"
          :src="preview.imageUrl.value"
          :style="framing.mediaStyle.value"
          :title="t({ en: 'Drag to choose what to show; scroll to zoom', ja: '掴んで動かすと映す位置を、ホイールで拡大・縮小を変えられます' })"
          alt=""
          draggable="false"
          @load="framing.onImageLoad"
          @pointerdown="framing.onPointerDown"
          @pointermove="framing.onPointerMove"
          @pointerup="framing.onPointerUp"
          @pointercancel="framing.onPointerUp"
          @wheel="onPreviewWheel"
        />

        <div v-if="preview.missing.value" class="movie-preview-empty">{{ t({ en: 'This file no longer exists', ja: 'この素材のファイルがありません' }) }}</div>
        <div v-else-if="!preview.current.value" class="movie-preview-empty">
          <template v-if="videoClips.length === 0">
            {{ t({ en: 'No scenes yet', ja: 'まだ場面がありません' }) }}
            <button type="button" class="quiet-button" @click="openSource('media')">{{ t({ en: 'Add a scene', ja: '場面を足す' }) }}</button>
          </template>
          <template v-else>{{ t({ en: 'End', ja: '終わり' }) }}</template>
        </div>

        <!-- 文字。できあがる動画と同じ順に重ねる（ずっと出す文字の上に、字幕） -->
        <div
          v-if="info"
          class="stage-canvas"
          :style="{ width: `${canvas.width}px`, height: `${canvas.height}px`, transform: `scale(${frameWidth / canvas.width})` }"
        >
          <div v-for="{ role, texts, place } in regions" :key="role" class="stage-region" :style="regionCss(place)">
            <StageTextView
              v-for="text in texts"
              :key="text.key"
              :text="text"
              :box="place"
              :orientation="orientation"
              :styles="info.styles"
              :hidden="placeOf(text) !== null"
              :selected="text.key === selectedKey"
              :editing="text.key === editingKey && placeOf(text) === null"
              @press="(event, element) => onPress(text, event, element)"
              @input="change({ text: $event })"
              @done="editingKey = null"
            />
          </div>
          <template v-for="text in placedFixed" :key="text.key">
            <StageTextView
              v-if="text.kind !== 'subtitle'"
              :text="text"
              :box="fixedTextPlace(text.kind, orientation, info)"
              :orientation="orientation"
              :styles="info.styles"
              :style="placedCss(placeOf(text) ?? { x: 0.5, y: 0.5 }, orientation)"
              :selected="text.key === selectedKey"
              :editing="text.key === editingKey"
              @press="(event, element) => onPress(text, event, element)"
              @input="change({ text: $event })"
              @done="editingKey = null"
            />
          </template>
          <StageTextView
            v-for="text in captions"
            :key="text.key"
            :text="text"
            :box="captionBox"
            :orientation="orientation"
            :styles="info.styles"
            :style="captionCss(text)"
            :selected="text.key === selectedKey"
            :editing="text.key === editingKey"
            @press="(event, element) => onPress(text, event, element)"
            @input="change({ text: $event })"
            @done="editingKey = null"
          />
        </div>
      </div>
    </div>

    <div
      v-if="selectedText && !editingKey"
      ref="tools"
      class="stage-tools-place"
      :style="toolsAt ? { left: `${toolsAt.left}px`, top: `${toolsAt.top}px` } : { visibility: 'hidden' }"
    >
      <StageTextTools />
    </div>
  </div>
</template>
