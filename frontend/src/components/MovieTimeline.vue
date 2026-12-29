<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { acceptsDrag, type DragItem, readDragItem } from '../modules/dragItem.ts'
import {
  type AudioClip,
  audioEnd,
  audioLanes,
  audioLength,
  formatClock,
  joinKey,
  joinSeconds,
  MAX_SUBTITLE_TRACKS,
  moveAudio,
  moveSubtitle,
  nearestSlot,
  overlappingSubtitleKeys,
  scrollToShow,
  secondTicks,
  snap,
  SUBTITLE_TRACK_KINDS,
  type SubtitleClip,
  subtitleEnd,
  type SubtitleTrack,
  type SubtitleTrackKind,
  timelineSeconds,
  trackIdOfKey,
  trackKey,
  trackNameOf,
  transitionLabel,
  trimAudioEnd,
  trimAudioStart,
  trimSubtitleEnd,
  trimSubtitleStart,
  trimVideoEnd,
  trimVideoStart,
  type VideoClip,
  videoStarts,
  videoTotal,
} from '../modules/movie.ts'
import AppIcon from './AppIcon.vue'
import AppMenu from './AppMenu.vue'
import FilmStrip from './FilmStrip.vue'
import IconButton from './IconButton.vue'
import MenuItem from './MenuItem.vue'

// Movie の画面のタイムライン。上に秒の目盛り、その下に映像のトラック（クリップを隙間なく並べる）と、
// 音声のトラック（クリップを好きな位置に置く。重なるものは段を分ける）と、字幕の段（タイトル・会話・ツッコミなど。
// 字幕を好きな位置に置き、上下のドラッグで別の段に移す。同じ段で時間の重なる字幕は赤い枠で知らせる）を並べる。
// 字幕の段の空いたところをダブルクリックすると、そこに字幕を入れ、字幕をダブルクリックすると、文字の欄に移る。
// クリップは押すと選んで、押した位置に再生位置を置き、ドラッグで動かし（映像は並べ替え）、左右の端のドラッグで使う範囲を変える。
// クリップの間のつなぎ目の印（◆）を押すと、そのつなぎ目を選ぶ（効果はツールバーの ✂ の横の ▾ で選ぶ）。
// 映像のクリップの背景には、画像ならその画像を、動画ならその時刻のコマを時間に沿って並べる（FilmStrip）。
// 目盛りや空いたところを押すと、そこに再生位置を置く。
// 右クリックすると、その位置（秒）と、押したクリップのキー（クリップの外なら null）と、画面の位置を
// context で知らせる（その位置のメニューを出す）。左クリックではメニューを出さない。
// 一覧の項目やファイルをドラッグして落とすと、落とした位置（秒）と中身を drop で知らせる。
// クリップが足されたら（addedKey が変わったら）、そのクリップが見える位置まで横にスクロールする。
// 映像の見出しには、映像のもとの音の音量（originalVolume。0〜1）のフェーダーと消音のボタンを置く
const originalVolume = defineModel<number>('originalVolume', { required: true })
const props = defineProps<{
  videoClips: VideoClip[]
  audioClips: AudioClip[]
  subtitles: SubtitleClip[]
  // 字幕の段（上から順に）
  subtitleTracks: SubtitleTrack[]
  pxPerSecond: number
  playhead: number
  selectedKey: string | null
  // 最後に足したクリップの key
  addedKey: string | null
  // ファイルが無くなっている素材・動画の URL。使っているクリップは、赤い枠と ⚠ で知らせる
  missingUrls: ReadonlySet<string>
}>()
const emit = defineEmits<{
  seek: [seconds: number]
  select: [key: string | null]
  updateVideo: [key: string, clip: VideoClip]
  updateAudio: [key: string, clip: AudioClip]
  updateSubtitle: [key: string, clip: SubtitleClip]
  moveVideo: [from: number, slot: number]
  drop: [seconds: number, item: DragItem | null, files: File[]]
  // trackId は、押したのが字幕の段の中なら、その段の id
  context: [seconds: number, clipKey: string | null, x: number, y: number, trackId: string | null]
  addSubtitle: [seconds: number, trackId: string]
  editSubtitle: [key: string]
  addTrack: [kind: SubtitleTrackKind]
}>()

const { t } = useLocale()
// クリップの両端の掴むところに出す説明
const HANDLE_TITLE = { en: 'Drag to change the length', ja: 'ドラッグで長さを変える' }

// 左の見出しの列の幅（px）。映像の見出しに音量のフェーダーを置ける幅にする
const HEAD_WIDTH = 104
// これより動かしたら、押した（選ぶ）のではなくドラッグとみなす（px）
const DRAG_THRESHOLD_PX = 3
// 音声を動かすとき、映像の境目や再生位置にこの距離（px）まで近づいたら吸い付ける
const MAGNET_PX = 8

const seconds = computed(() => timelineSeconds(props.videoClips, props.audioClips, props.subtitles))
const width = computed(() => seconds.value * props.pxPerSecond)
const ticks = computed(() => secondTicks(seconds.value, props.pxPerSecond))
// 格子の縦の線は、秒の目盛りにだけ引く（0.5 秒・0.1 秒の目盛りは目盛りの行にだけ出す）
const gridTicks = computed(() => ticks.value.filter((tick) => tick.level === 'major' || tick.level === 'second'))
const starts = computed(() => videoStarts(props.videoClips))
const lanes = computed(() => audioLanes(props.audioClips))
const laneCount = computed(() => Math.max(1, ...lanes.value.map((lane) => lane + 1)))
// 段に置いてある字幕
function subtitlesOf(trackId: string): SubtitleClip[] {
  return props.subtitles.filter((clip) => clip.track === trackId)
}
const overlapping = computed(() => overlappingSubtitleKeys(props.subtitles))

// ---- 映像のもとの音

// 消音する前の音量。消音を戻すときにこの音量にする
let volumeBeforeMute = 1

function toggleMute() {
  if (originalVolume.value > 0) {
    volumeBeforeMute = originalVolume.value
    originalVolume.value = 0
  } else {
    originalVolume.value = volumeBeforeMute
  }
}

function volumeLabel(): string {
  return t({ en: `Original sound of the videos: ${Math.round(originalVolume.value * 100)}%`, ja: `動画のもとの音: ${Math.round(originalVolume.value * 100)}%` })
}

// index+1 本目の前のつなぎ目の説明（効果と、実際に重ねる長さ）
function joinDescription(index: number): { en: string; ja: string } {
  const previous = props.videoClips[index]
  const next = props.videoClips[index + 1]
  if (!previous || !next) return { en: '', ja: '' }
  const label = transitionLabel(next.transition)
  if (next.transition === 'none') return { en: `Transition: ${label.en}`, ja: `つなぎ目の効果: ${label.ja}` }
  const seconds = joinSeconds(previous, next)
  return { en: `Transition: ${label.en} (${seconds}s)`, ja: `つなぎ目の効果: ${label.ja}（${seconds}秒）` }
}

function px(value: number): string {
  return `${value * props.pxPerSecond}px`
}

// ---- ドラッグ

type DragKind =
  | 'video-move'
  | 'video-start'
  | 'video-end'
  | 'audio-move'
  | 'audio-start'
  | 'audio-end'
  | 'subtitle-move'
  | 'subtitle-start'
  | 'subtitle-end'
type Drag = {
  kind: DragKind
  index: number
  x: number
  moved: boolean
  video?: VideoClip
  audio?: AudioClip
  subtitle?: SubtitleClip
  // 字幕を掴んだときの、画面の縦の位置（px）
  y?: number
}

let drag: Drag | null = null
// 映像のクリップに並べるコマの高さ（px）
const FILM_HEIGHT = 56
// 並べ替えのドラッグ中の、映像のクリップの横のずれ（px）と、入れ先の境目
const movingKey = ref<string | null>(null)
const moveOffset = ref(0)
const dropSlot = ref<number | null>(null)
// 映像の左端（使い始めの位置）を掴んでいる間は true。離すまで、クリップの絵を取り直さない
const trimmingStart = ref(false)

function startVideo(event: PointerEvent, kind: DragKind, index: number) {
  const clip = props.videoClips[index]
  if (!clip || event.button !== 0) return
  event.stopPropagation()
  emit('select', clip.key)
  begin({ kind, index, x: event.clientX, moved: false, video: clip })
}

function startAudio(event: PointerEvent, kind: DragKind, index: number) {
  const clip = props.audioClips[index]
  if (!clip || event.button !== 0) return
  event.stopPropagation()
  emit('select', clip.key)
  begin({ kind, index, x: event.clientX, moved: false, audio: clip })
}

function startSubtitle(event: PointerEvent, kind: DragKind, clip: SubtitleClip) {
  if (event.button !== 0) return
  event.stopPropagation()
  onSecondPress(event, () => emit('editSubtitle', clip.key))
  emit('select', clip.key)
  begin({ kind, index: 0, x: event.clientX, y: event.clientY, moved: false, subtitle: clip })
}

function begin(next: Drag) {
  drag = next
  trimmingStart.value = next.kind === 'video-start'
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

function onMove(event: PointerEvent) {
  if (!drag) return
  const dx = event.clientX - drag.x
  // 字幕は、上下に別の段まで動かしたときも、動かし始めたことにする
  const track = drag.kind === 'subtitle-move' && drag.subtitle ? trackFrom(drag.subtitle.track, event.clientY - (drag.y ?? event.clientY)) : null
  const crossed = track !== null && track !== drag.subtitle?.track
  if (!drag.moved && Math.abs(dx) < DRAG_THRESHOLD_PX && !crossed) return
  drag.moved = true
  const delta = dx / props.pxPerSecond
  const { video, audio, subtitle } = drag
  switch (drag.kind) {
    case 'video-start':
      if (video) emit('updateVideo', video.key, trimVideoStart(video, delta))
      break
    case 'video-end':
      if (video) emit('updateVideo', video.key, trimVideoEnd(video, delta))
      break
    case 'video-move':
      if (video) {
        movingKey.value = video.key
        moveOffset.value = dx
        dropSlot.value = nearestSlot(props.videoClips, videoCenter(drag.index, video, delta))
      }
      break
    case 'audio-move':
      if (audio) emit('updateAudio', audio.key, moveAudio(audio, magnet(audio.at + delta, audioLength(audio))))
      break
    case 'audio-start':
      if (audio) emit('updateAudio', audio.key, trimAudioStart(audio, delta))
      break
    case 'audio-end':
      if (audio) emit('updateAudio', audio.key, trimAudioEnd(audio, delta))
      break
    case 'subtitle-move':
      if (subtitle) {
        const moved = moveSubtitle(subtitle, magnet(subtitle.at + delta, subtitle.seconds))
        emit('updateSubtitle', subtitle.key, { ...moved, track: track ?? subtitle.track })
      }
      break
    case 'subtitle-start':
      if (subtitle) emit('updateSubtitle', subtitle.key, trimSubtitleStart(subtitle, delta))
      break
    case 'subtitle-end':
      if (subtitle) emit('updateSubtitle', subtitle.key, trimSubtitleEnd(subtitle, delta))
      break
  }
}

function onUp(event?: Event) {
  if (drag?.kind === 'video-move' && drag.moved && dropSlot.value !== null) emit('moveVideo', drag.index, dropSlot.value)
  // 動かさずに押して離したら、その位置に再生位置を置く（ドラッグしたときは動かさない）
  if (drag && !drag.moved && event instanceof PointerEvent && event.type === 'pointerup') emit('seek', secondsAt(event.clientX))
  drag = null
  trimmingStart.value = false
  movingKey.value = null
  moveOffset.value = 0
  dropSlot.value = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('pointercancel', onUp)
  // 別の段に移したら、移した先を見せる
  showSelectedTrack()
}

onBeforeUnmount(() => onUp())

// 段 from の真ん中から dy px 動いたところにある、字幕の段の id。段の外なら null。
// 掴むと下の欄が開いて Timeline が動くことがあるので、画面の位置ではなく、掴んでから動かした量で決める
function trackFrom(from: string, dy: number): string | null {
  const rows = [...(scroller.value?.querySelectorAll<HTMLElement>('[data-track-id]') ?? [])]
  const start = rows.find((row) => row.dataset.trackId === from)
  if (!start) return null
  const y = start.offsetTop + start.offsetHeight / 2 + dy
  return rows.find((row) => y >= row.offsetTop && y < row.offsetTop + row.offsetHeight)?.dataset.trackId ?? null
}

// ---- 字幕の段のダブルクリック

// 1回目に押すと下の欄が開閉して Timeline が上下に動き、2回目は別のものの上になることがある。
// そのためブラウザーの dblclick は使わず、同じ位置を続けて押したかを画面の位置で見分け、1回目に押したものに対して action を行う
const DOUBLE_PRESS_MS = 400
const DOUBLE_PRESS_PX = 6
let forgetPress = () => {}

function onSecondPress(first: PointerEvent, action: () => void) {
  forgetPress()
  let accepted = false
  const onPress = (event: PointerEvent) => {
    const near = Math.hypot(event.clientX - first.clientX, event.clientY - first.clientY) <= DOUBLE_PRESS_PX
    if (accepted || event.button !== 0 || !near || event.timeStamp - first.timeStamp > DOUBLE_PRESS_MS) {
      forgetPress()
      return
    }
    // 2回目に押したところにあるものは動かさない
    event.preventDefault()
    event.stopPropagation()
    accepted = true
  }
  // 押し終わってから行う（押している途中に文字の欄へ移ると、離したときに外れるため）
  const onClick = (event: MouseEvent) => {
    if (!accepted) return
    event.preventDefault()
    event.stopPropagation()
    forgetPress()
    action()
  }
  forgetPress = () => {
    window.removeEventListener('pointerdown', onPress, true)
    window.removeEventListener('click', onClick, true)
    forgetPress = () => {}
  }
  window.addEventListener('pointerdown', onPress, true)
  window.addEventListener('click', onClick, true)
}
onBeforeUnmount(() => forgetPress())

// 字幕の段の空いたところを押したとき。続けてもう一度押したら、そこに字幕を入れる
function onSubtitleLaneDown(event: PointerEvent, trackId: string) {
  if (event.button !== 0) return
  const seconds = secondsAt(event.clientX)
  onSecondPress(event, () => emit('addSubtitle', seconds, trackId))
  onScrubDown(event, true)
}

// 段の種類を選んで足す。続けて同じものを選べるよう、選択は戻しておく
// 足す段の種類のメニュー。ボタンは v-for の中にあるので、ref は並びで届く
const addTrackButton = ref<InstanceType<typeof IconButton>[] | null>(null)
const addTrackOpen = ref(false)

function onAddTrack(kind: SubtitleTrackKind) {
  addTrackOpen.value = false
  emit('addTrack', kind)
}

function trackName(track: SubtitleTrack): string {
  return t(trackNameOf(track))
}

// 動かしている映像のクリップの真ん中の位置（秒）
function videoCenter(index: number, clip: VideoClip, delta: number): number {
  return (starts.value[index] ?? 0) + clip.seconds / 2 + delta
}

// 音声・字幕の頭か終わりが、映像の境目・再生位置の近くなら、そこにそろえた頭の位置を返す
function magnet(at: number, length: number): number {
  const targets = [...starts.value, videoTotal(props.videoClips), props.playhead]
  const reach = MAGNET_PX / props.pxPerSecond
  for (const target of targets) {
    if (Math.abs(at - target) < reach) return target
    if (Math.abs(at + length - target) < reach) return target - length
  }
  return snap(at)
}

// ---- 再生位置

// 目盛りや空いたところを押す（ドラッグする）と、その位置に再生位置を置く
let scrubbing = false

function positionOf(event: PointerEvent, element: HTMLElement): number {
  return Math.max(0, (event.clientX - element.getBoundingClientRect().left) / props.pxPerSecond)
}

function onScrubDown(event: PointerEvent, clearSelection: boolean) {
  if (event.button !== 0) return
  const element = event.currentTarget as HTMLElement
  element.setPointerCapture(event.pointerId)
  scrubbing = true
  if (clearSelection) emit('select', null)
  emit('seek', snap(positionOf(event, element)))
}

function onScrubMove(event: PointerEvent) {
  if (scrubbing) emit('seek', snap(positionOf(event, event.currentTarget as HTMLElement)))
}

function onScrubUp() {
  scrubbing = false
}

// ---- 横のスクロール

const scroller = ref<HTMLElement | null>(null)

// 中身の見えている幅（px）。左の見出しの列は除く。隠れているあいだは 0
function viewWidth(): number {
  return Math.max(0, (scroller.value?.clientWidth ?? 0) - HEAD_WIDTH)
}

function scrollToStart() {
  scroller.value?.scrollTo({ left: 0 })
}

defineExpose({ viewWidth, scrollToStart })

// 見えている範囲（トラックの頭からの px）。動画のコマを、見えているところから取るのに使う。
// 少し動かすたびに並べ直さないよう、大まかに広げて持つ。隠れているあいだは、どちらも 0
const VIEW_STEP_PX = 128
const viewLeft = ref(0)
const viewRight = ref(0)

function measureView() {
  const view = viewWidth()
  const left = scroller.value?.scrollLeft ?? 0
  viewLeft.value = view === 0 ? 0 : Math.floor(left / VIEW_STEP_PX) * VIEW_STEP_PX
  viewRight.value = view === 0 ? 0 : Math.ceil((left + view) / VIEW_STEP_PX) * VIEW_STEP_PX
}

// key のクリップの始まりと終わり（秒）。無ければ null
function clipRange(key: string): { start: number; end: number } | null {
  const index = props.videoClips.findIndex((clip) => clip.key === key)
  const video = props.videoClips[index]
  if (video) {
    const start = starts.value[index] ?? 0
    return { start, end: start + video.seconds }
  }
  const audio = props.audioClips.find((clip) => clip.key === key)
  if (audio) return { start: audio.at, end: audioEnd(audio) }
  const subtitle = props.subtitles.find((clip) => clip.key === key)
  return subtitle ? { start: subtitle.at, end: subtitleEnd(subtitle) } : null
}

// 足されたのに、まだ見せていないクリップ。隠れているあいだ（ほかの画面から足した・パネルを閉じている）は、出てくるまで待つ
let unseenKey: string | null = null

function showAdded() {
  const view = viewWidth()
  if (unseenKey === null || !scroller.value || view === 0) return
  const range = clipRange(unseenKey)
  unseenKey = null
  if (!range) return
  const left = scrollToShow(scroller.value.scrollLeft, view, range.start * props.pxPerSecond, range.end * props.pxPerSecond)
  if (left !== null) scroller.value.scrollTo({ left, behavior: 'smooth' })
}

// 足したクリップで Timeline が伸びてからスクロールするよう、描き終わってから見る
watch(
  () => props.addedKey,
  (key) => {
    unseenKey = key
    showAdded()
  },
  { flush: 'post' },
)

// 選んだ字幕・段が、縦のスクロールで隠れていたら見えるところに出す（段が多いと、Timeline の中を縦にスクロールする）
function showSelectedTrack() {
  const element = scroller.value
  const id = trackIdOfKey(props.selectedKey) ?? props.subtitles.find((clip) => clip.key === props.selectedKey)?.track
  if (!element || drag || id === undefined) return
  const row = element.querySelector<HTMLElement>(`[data-track-id="${CSS.escape(id)}"]`)
  const ruler = element.querySelector<HTMLElement>('.movie-ruler-row')
  if (!row || !ruler) return
  const top = row.offsetTop - ruler.offsetHeight
  const bottom = row.offsetTop + row.offsetHeight - element.clientHeight
  if (element.scrollTop > top) element.scrollTop = top
  else if (element.scrollTop < bottom) element.scrollTop = bottom
}
watch(() => props.selectedKey, showSelectedTrack, { flush: 'post' })

// 隠れていた Timeline が出てきたら（幅が付いたら）、待っていたクリップを見せる
let observer: ResizeObserver | undefined
onMounted(() => {
  if (!scroller.value) return
  observer = new ResizeObserver(() => {
    measureView()
    showAdded()
    showSelectedTrack()
  })
  observer.observe(scroller.value)
})
onBeforeUnmount(() => observer?.disconnect())

// ---- 一覧の項目・ファイルを落とす

// 落とす位置（秒）。ドラッグしてきていなければ null
const dropAt = ref<number | null>(null)

// 画面の横の位置を、タイムラインの頭からの秒にする
function secondsAt(clientX: number): number {
  const element = scroller.value
  if (!element) return 0
  const x = clientX - element.getBoundingClientRect().left + element.scrollLeft - HEAD_WIDTH
  return snap(Math.max(0, x / props.pxPerSecond))
}

// 右クリックした位置と、押したクリップを知らせる（つなぎ目の印やクリップの端の上でも、その位置にする）
function onContextMenu(event: MouseEvent) {
  const clip = (event.target as HTMLElement).closest<HTMLElement>('[data-clip-key]')
  const track = (event.target as HTMLElement).closest<HTMLElement>('[data-track-id]')
  emit('context', secondsAt(event.clientX), clip?.dataset.clipKey ?? null, event.clientX, event.clientY, track?.dataset.trackId ?? null)
}

function onDragOver(event: DragEvent) {
  if (!acceptsDrag(event.dataTransfer)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dropAt.value = secondsAt(event.clientX)
}

function onDragLeave(event: DragEvent) {
  // 中の要素に移っただけなら、落とす位置の線は残す
  if (!scroller.value?.contains(event.relatedTarget as Node | null)) dropAt.value = null
}

function onDrop(event: DragEvent) {
  dropAt.value = null
  const transfer = event.dataTransfer
  if (!acceptsDrag(transfer) || !transfer) return
  event.preventDefault()
  // 中身は、落としたこの場でしか読めないので、ここで取り出して渡す
  emit('drop', secondsAt(event.clientX), readDragItem(transfer), [...transfer.files])
}

// 映像のクリップに出す説明
function videoTitle(clip: VideoClip): string {
  const range =
    clip.source.sourceSeconds === null
      ? t({ en: `image, ${clip.seconds.toFixed(1)} s`, ja: `画像・${clip.seconds.toFixed(1)}秒` })
      : t({
          en: `${formatClock(clip.start, true)}–${formatClock(clip.start + clip.seconds, true)} of the source`,
          ja: `もとの${formatClock(clip.start, true)}〜${formatClock(clip.start + clip.seconds, true)}`,
        })
  const gone = props.missingUrls.has(clip.source.url) ? t({ en: ' — file no longer exists', ja: '・ファイルがありません' }) : ''
  return `${clip.source.title}（${range}${gone}）`
}
</script>

<template>
  <div class="movie-timeline" :style="{ '--movie-head-width': `${HEAD_WIDTH}px` }">
    <div
      ref="scroller"
      :class="['movie-timeline-scroll', { dropping: dropAt !== null }]"
      @scroll.passive="measureView"
      @contextmenu.prevent="onContextMenu"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <div class="movie-timeline-content">
        <!-- 秒の目盛り -->
        <div class="movie-row movie-ruler-row">
          <span class="movie-head">{{ t({ en: 'Time', ja: '時間' }) }}</span>
          <div
            class="movie-ruler"
            :style="{ width: `${width}px` }"
            :title="t({ en: 'Click or drag to move the playhead', ja: '押す・ドラッグすると、再生位置を動かします' })"
            @pointerdown="onScrubDown($event, false)"
            @pointermove="onScrubMove"
            @pointerup="onScrubUp"
            @pointercancel="onScrubUp"
          >
            <span
              v-for="tick in ticks"
              :key="tick.seconds"
              :class="['movie-tick', tick.level]"
              :style="{ left: px(tick.seconds) }"
            >
              <span v-if="tick.label" class="movie-tick-label">{{ tick.label }}</span>
            </span>
          </div>
        </div>

        <!-- 映像のトラック -->
        <div class="movie-row movie-video-row">
          <div class="movie-head movie-video-head">
            <span class="movie-head-name"><AppIcon name="film" :size="16" />{{ t({ en: 'Video', ja: '映像' }) }}</span>
            <!-- 映像のもとの音。動画編集ソフトのトラックの音量のように、見出しで変える -->
            <span class="movie-track-volume" :title="volumeLabel()">
              <IconButton
                bare
                :icon="originalVolume > 0 ? 'volume-2' : 'volume-x'"
                :size="16"
                :label="originalVolume > 0 ? { en: 'Mute the original sound', ja: 'もとの音を消す' } : { en: 'Unmute the original sound', ja: 'もとの音を戻す' }"
                :aria-pressed="originalVolume === 0"
                @click="toggleMute"
              />
              <input v-model.number="originalVolume" type="range" min="0" max="1" step="0.05" :aria-label="volumeLabel()" />
            </span>
          </div>
          <div
            class="movie-lane movie-video-lane"
            :style="{ width: `${width}px` }"
            @pointerdown="onScrubDown($event, true)"
            @pointermove="onScrubMove"
            @pointerup="onScrubUp"
            @pointercancel="onScrubUp"
          >
            <!-- 格子。目盛りと同じ位置に縦の線を引く -->
            <span
              v-for="tick in gridTicks"
              :key="`grid-${tick.seconds}`"
              :class="['movie-grid-line', tick.level]"
              :style="{ left: px(tick.seconds) }"
              aria-hidden="true"
            />
            <div
              v-for="(clip, index) in videoClips"
              :key="clip.key"
              :data-clip-key="clip.key"
              :class="[
                'movie-clip',
                'video',
                {
                  image: clip.source.sourceSeconds === null,
                  selected: clip.key === selectedKey,
                  moving: clip.key === movingKey,
                  missing: missingUrls.has(clip.source.url),
                },
              ]"
              :style="{
                left: px(starts[index] ?? 0),
                width: px(clip.seconds),
                transform: clip.key === movingKey ? `translateX(${moveOffset}px)` : undefined,
                backgroundImage: clip.source.sourceSeconds === null && !missingUrls.has(clip.source.url) ? `url(${clip.source.url})` : undefined,
              }"
              :title="videoTitle(clip)"
              @pointerdown="startVideo($event, 'video-move', index)"
            >
              <FilmStrip
                v-if="clip.source.sourceSeconds !== null && !missingUrls.has(clip.source.url)"
                :url="clip.source.url"
                :start="clip.start"
                :seconds="clip.seconds"
                :px-per-second="pxPerSecond"
                :height="FILM_HEIGHT"
                :visible-from="viewLeft - (starts[index] ?? 0) * pxPerSecond"
                :visible-to="viewRight - (starts[index] ?? 0) * pxPerSecond"
                :hold="trimmingStart"
              />
              <span class="movie-clip-handle start" :title="t(HANDLE_TITLE)" @pointerdown="startVideo($event, 'video-start', index)" />
              <span class="movie-clip-name"><AppIcon v-if="missingUrls.has(clip.source.url)" name="triangle-alert" :size="16" />{{ clip.source.title }}</span>
              <span class="movie-clip-length">{{ clip.seconds.toFixed(1) }}s</span>
              <span class="movie-clip-handle end" :title="t(HANDLE_TITLE)" @pointerdown="startVideo($event, 'video-end', index)" />
            </div>
            <!-- つなぎ目の印。効果をかけているつなぎ目は色を付けて ✨ を出す -->
            <IconButton
              v-for="(clip, index) in videoClips.slice(1)"
              :key="`join-${clip.key}`"
              bare
              :class="['movie-join', { active: clip.transition !== 'none', selected: joinKey(clip.key) === selectedKey }]"
              :style="{ left: px(starts[index + 1] ?? 0) }"
              icon="blend"
              :size="16"
              :label="joinDescription(index)"
              @pointerdown.stop
              @click="emit('select', joinKey(clip.key))"
            />
            <!-- 並べ替えの入れ先 -->
            <span
              v-if="dropSlot !== null"
              class="movie-drop"
              :style="{ left: px(dropSlot < videoClips.length ? (starts[dropSlot] ?? 0) : videoTotal(videoClips)) }"
            />
          </div>
        </div>

        <!-- 音声のトラック。重なる音声は段を分ける -->
        <div class="movie-row movie-audio-row">
          <span class="movie-head movie-head-name"><AppIcon name="music" :size="16" />{{ t({ en: 'Audio', ja: '音声' }) }}</span>
          <div
            class="movie-lane movie-audio-lane"
            :style="{ width: `${width}px`, height: `calc(${laneCount} * var(--movie-audio-lane-height))` }"
            @pointerdown="onScrubDown($event, true)"
            @pointermove="onScrubMove"
            @pointerup="onScrubUp"
            @pointercancel="onScrubUp"
          >
            <!-- 格子。目盛りと同じ位置に縦の線を引く -->
            <span
              v-for="tick in gridTicks"
              :key="`grid-${tick.seconds}`"
              :class="['movie-grid-line', tick.level]"
              :style="{ left: px(tick.seconds) }"
              aria-hidden="true"
            />
            <div
              v-for="(clip, index) in audioClips"
              :key="clip.key"
              :data-clip-key="clip.key"
              :class="['movie-clip', 'audio', { selected: clip.key === selectedKey, missing: missingUrls.has(clip.url) }]"
              :style="{
                left: px(clip.at),
                width: px(audioLength(clip)),
                top: `calc(${lanes[index] ?? 0} * var(--movie-audio-lane-height))`,
              }"
              :title="`${clip.title}（${formatClock(clip.at, true)}〜${formatClock(clip.at + audioLength(clip), true)}${clip.repeat > 1 ? t({ en: `, ${clip.repeat} times`, ja: `・${clip.repeat}回` }) : ''}）`"
              @pointerdown="startAudio($event, 'audio-move', index)"
            >
              <span class="movie-clip-handle start" :title="t(HANDLE_TITLE)" @pointerdown="startAudio($event, 'audio-start', index)" />
              <!-- 繰り返しの区切り -->
              <span v-for="n in clip.repeat - 1" :key="n" class="movie-loop-mark" :style="{ left: px(clip.seconds * n) }" aria-hidden="true" />
              <span class="movie-clip-name"><AppIcon v-if="missingUrls.has(clip.url)" name="triangle-alert" :size="16" /><template v-if="clip.repeat > 1"><AppIcon name="repeat" :size="16" />{{ clip.repeat }} </template>{{ clip.title }}</span>
              <span class="movie-clip-length">{{ clip.repeat > 1 ? `${clip.seconds.toFixed(1)}s × ${clip.repeat}` : `${clip.seconds.toFixed(1)}s` }}</span>
              <span class="movie-clip-handle end" :title="t(HANDLE_TITLE)" @pointerdown="startAudio($event, 'audio-end', index)" />
            </div>
          </div>
        </div>

        <!-- 字幕の段。同じ段で時間の重なる字幕は赤い枠にする -->
        <div v-for="(track, order) in subtitleTracks" :key="track.id" class="movie-row movie-subtitle-row" :data-track-id="track.id">
          <div class="movie-head movie-subtitle-head">
            <button
              type="button"
              :class="['movie-track-name', { selected: trackKey(track.id) === selectedKey }]"
              :aria-pressed="trackKey(track.id) === selectedKey"
              :title="t({ en: `${trackName(track)}: name, look and place of this track`, ja: `${trackName(track)}: この段の名前・見た目・場所を変える` })"
              @click="emit('select', trackKey(track.id))"
            >
              {{ trackName(track) }}
            </button>
            <!-- 段を足す。いちばん下の段の見出しにだけ出す -->
            <template v-if="order === subtitleTracks.length - 1 && subtitleTracks.length < MAX_SUBTITLE_TRACKS">
              <IconButton
                ref="addTrackButton"
                bare
                class="movie-track-add"
                icon="plus"
                :size="16"
                :label="{ en: 'Add a subtitle track', ja: '字幕の段を足す' }"
                aria-haspopup="menu"
                :aria-expanded="addTrackOpen"
                @click="addTrackOpen = !addTrackOpen"
              />
              <AppMenu v-if="addTrackOpen" :label="{ en: 'Add a subtitle track', ja: '字幕の段を足す' }" :anchor="addTrackButton?.[0]?.element" @close="addTrackOpen = false">
                <MenuItem
                  v-for="(kind, value) in SUBTITLE_TRACK_KINDS"
                  :key="value"
                  :label="value === 'text' ? { en: 'Other', ja: 'そのほか' } : kind.label"
                  @click="onAddTrack(value)"
                />
              </AppMenu>
            </template>
          </div>
          <div
            class="movie-lane movie-subtitle-lane"
            :style="{ width: `${width}px` }"
            :title="t({ en: 'Double-click to add a subtitle', ja: 'ダブルクリックで字幕を入れる' })"
            @pointerdown="onSubtitleLaneDown($event, track.id)"
            @pointermove="onScrubMove"
            @pointerup="onScrubUp"
            @pointercancel="onScrubUp"
          >
            <span
              v-for="tick in gridTicks"
              :key="`grid-${tick.seconds}`"
              :class="['movie-grid-line', tick.level]"
              :style="{ left: px(tick.seconds) }"
              aria-hidden="true"
            />
            <div
              v-for="clip in subtitlesOf(track.id)"
              :key="clip.key"
              :data-clip-key="clip.key"
              :class="['movie-clip', 'subtitle', { selected: clip.key === selectedKey, overlapping: overlapping.has(clip.key), empty: !clip.text.trim() }]"
              :style="{ left: px(clip.at), width: px(clip.seconds) }"
              :title="`${clip.text.trim() || t({ en: '(no text yet)', ja: '（まだ文字がありません）' })}（${formatClock(clip.at, true)}〜${formatClock(clip.at + clip.seconds, true)}）`"
              @pointerdown="startSubtitle($event, 'subtitle-move', clip)"
            >
              <span class="movie-clip-handle start" :title="t(HANDLE_TITLE)" @pointerdown="startSubtitle($event, 'subtitle-start', clip)" />
              <span class="movie-clip-name">{{ clip.text.trim() || t({ en: '(no text)', ja: '（文字なし）' }) }}</span>
              <span class="movie-clip-handle end" :title="t(HANDLE_TITLE)" @pointerdown="startSubtitle($event, 'subtitle-end', clip)" />
            </div>
          </div>
        </div>

        <!-- 落とす位置の縦線 -->
        <span v-if="dropAt !== null" class="movie-drop-at" :style="{ left: `${HEAD_WIDTH + dropAt * pxPerSecond}px` }" aria-hidden="true">
          <span class="movie-drop-label">{{ formatClock(dropAt, true) }}</span>
        </span>

        <!-- 再生位置の縦線 -->
        <span class="movie-playhead" :style="{ left: `${HEAD_WIDTH + playhead * pxPerSecond}px` }" aria-hidden="true" />
      </div>
    </div>
  </div>
</template>
