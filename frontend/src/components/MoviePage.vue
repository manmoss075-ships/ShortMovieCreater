<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useCaptionDrag } from '../composables/useCaptionDrag.ts'
import { useClipFraming } from '../composables/useClipFraming.ts'
import { isTextField, useEditCuts } from '../composables/useEditHistory.ts'
import { useElementHeight } from '../composables/useElementHeight.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useMoviePreview } from '../composables/useMoviePreview.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { usePanelResize } from '../composables/usePanelResize.ts'
import { useProjectExport } from '../composables/useProjectExport.ts'
import { useSourceListScroll } from '../composables/useSourceListScroll.ts'
import { useUndoNotice } from '../composables/useUndoNotice.ts'
import { useFrameRest } from '../composables/useVideoFrames.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { ACCEPT, ACCEPT_AUDIO } from '../modules/asset.ts'
import { type DragItem, writeDragItem } from '../modules/dragItem.ts'
import {
  audioLength,
  canSplitAt,
  DEFAULT_FRAMING,
  fitZoomPercent,
  formatClock,
  imageSecondsOf,
  joinAt,
  joinSeconds,
  joinShortened,
  MAX_AUDIO_REPEAT,
  MAX_IMAGE_ZOOM,
  MAX_MOVIE_SECONDS,
  MAX_SUBTITLE_LENGTH,
  MAX_ZOOM_PERCENT,
  MIN_CLIP_SECONDS,
  MIN_ZOOM_PERCENT,
  repeatAudio,
  snap,
  SNAP_SECONDS,
  SUBTITLE_TRACK_KINDS,
  subtitlesAt,
  type SubtitleTrack,
  timelineEnd,
  trackIdOfKey,
  TRANSITION_GROUPS,
  TRANSITION_LENGTHS,
  transitionLengthLabel,
  type VideoClip,
  zoomFraming,
} from '../modules/movie.ts'
import { UNTITLED_PROJECT } from '../modules/project.ts'
import { formatDuration } from '../modules/video.ts'
import type { MovieTransition } from '../types/api.ts'
import AssetGrid from './AssetGrid.vue'
import AssetsIcon from './AssetsIcon.vue'
import MovieContextMenu from './MovieContextMenu.vue'
import MovieMediaSwitch from './MovieMediaSwitch.vue'
import ExportPanel from './ExportPanel.vue'
import MovieTimeline from './MovieTimeline.vue'
import ProjectSaveState from './ProjectSaveState.vue'
import RangePicker from './RangePicker.vue'
import SavedVideoThumbnail from './SavedVideoThumbnail.vue'
import SubtitleTrackFields from './SubtitleTrackFields.vue'

const {
  videoClips,
  audioClips,
  subtitles,
  title,
  orientation,
  originalVolume,
  subtitleTracks,
  selectedKey,
  addedKey,
  selectedVideo,
  selectedAudio,
  selectedSubtitle,
  selectedTrack,
  selectedJoin,
  insertPlace,
  picking,
  misfitMedia,
  imageSeconds,
  playhead,
  pxPerSecond,
  zoomPercent,
  busy,
  error,
  beats,
  uploadCount,
  total,
  candidates,
  problem,
  addCandidate,
  addCandidateById,
  addAsset,
  repickRange,
  dismissMisfit,
  uploadFiles,
  loadBeats,
  addBeat,
  addSubtitle,
  addSubtitleTrack,
  updateSubtitleTrack,
  removeSubtitleTrack,
  usePlaceForTrack,
  select,
  updateVideo,
  updateAudio,
  updateSubtitle,
  moveVideo,
  remove,
  setTransition,
  setTransitionSeconds,
  splitWithTransition,
  splitAtPlayhead,
  seek,
  zoom,
  setZoom,
  clearAll,
  canUndo,
  canRedo,
  undo,
  redo,
  cutHistory,
  missingUrls,
  sourceUrls,
  checkSources,
} = useMovieEditor()
const { tab, go } = useNavigation()
const { selected: playingVideo, reload: reloadVideos } = useVideoLibrary()
const { notice, show: showUndo } = useUndoNotice()
const { panelOpen: exportOpen, exporting, exported, start: startExport } = useProjectExport()
const { t } = useLocale()

const previewVideo = ref<HTMLVideoElement | null>(null)
// 下に貼り付けた Timeline のパネル。高さを測って、ページの下の余白とプレビューの大きさに使う
const bottomPanel = ref<HTMLElement | null>(null)
const bottomPanelHeight = useElementHeight(bottomPanel)
// パネルを開いているか。閉じると操作のボタンの行だけを残し、Timeline と数値の欄を隠す
const panelOpen = ref(true)
// パネルの上の縁を上下に引っ張って変えた高さ。閉じているあいだは使わない
const panelResize = usePanelResize(bottomPanel)
const preview = useMoviePreview(previewVideo, playhead, videoClips, audioClips, originalVolume, missingUrls)
// 再生している間は、Timeline に並べるコマをゆっくり取る（再生が途切れないように）
useFrameRest(() => preview.playing.value)
// プレビューの写真・動画を掴んで、映す位置と拡大率を決める
const framing = useClipFraming(preview.current, orientation, updateVideo, select)

// 「使うところを選ぶ」画面や、作った動画を大きく再生する画面を開いたら、後ろのプレビューは止める
watch([picking, playingVideo], ([pick, video]) => {
  if (pick || video) preview.pause()
})

// 再生位置を動かす。鳴っていれば、そこから鳴らし直す
function onSeek(seconds: number) {
  seek(seconds)
  preview.restartFrom(playhead.value)
}

// ---- 元に戻す・やり直す

const { onEditWheel } = useEditCuts(cutHistory)

// 戻すと再生位置が範囲に収まるので、鳴っていれば、そこから鳴らし直す
function onUndo() {
  undo()
  preview.restartFrom(playhead.value)
}

function onRedo() {
  redo()
  preview.restartFrom(playhead.value)
}

function onPreviewWheel(event: WheelEvent) {
  onEditWheel()
  framing.onWheel(event)
}

// ⌘Z・Ctrl+Z で元に戻し、⇧⌘Z・Ctrl+Shift+Z・Ctrl+Y でやり直す。ほかの組み合わせはブラウザーに任せる。
// 文字を打つ欄では、欄の中の「元に戻す」（ブラウザーの標準の動き）に任せる
function onHistoryKey(event: KeyboardEvent) {
  if (event.altKey || contextMenu.value || isTextField(event.target)) return
  if (event.target instanceof HTMLElement && event.target.closest('dialog')) return
  const key = event.key.toLowerCase()
  if (key === 'z') {
    event.preventDefault()
    if (event.shiftKey) onRedo()
    else onUndo()
  } else if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault()
    onRedo()
  }
}

// ---- 字幕

// プレビューに重ねる、再生位置の字幕（下の段から順に。段ごとに1つ）。掴んで動かすと、置く場所が変わる
const captions = computed(() => subtitlesAt(subtitles.value, subtitleTracks.value, playhead.value))
const captionDrag = useCaptionDrag(orientation, updateSubtitle, select)
// 選んでいる字幕の段
const subtitleTrack = computed(() => subtitleTracks.value.find((track) => track.id === selectedSubtitle.value?.track) ?? null)

// 選んでいる字幕を、その段の場所に戻す
function resetSubtitlePosition() {
  const clip = selectedSubtitle.value
  if (clip) updateSubtitle(clip.key, { ...clip, position: null })
}

function setSubtitleTrack(event: Event) {
  const clip = selectedSubtitle.value
  if (clip) updateSubtitle(clip.key, { ...clip, track: (event.target as HTMLSelectElement).value })
}

function trackName(track: SubtitleTrack): string {
  return track.name.trim() || t(SUBTITLE_TRACK_KINDS.text.label)
}

// 段を、置いてある字幕ごと消す。知らせの「元に戻す」は、⌘Z と同じ履歴で戻す
function deleteTrack(track: SubtitleTrack) {
  const isLatest = removeSubtitleTrack(track.id)
  if (!isLatest) return
  showUndo(
    { en: `Deleted the "${trackName(track)}" track`, ja: `字幕の段「${trackName(track)}」を削除しました` },
    {
      undo: () => {
        onUndo()
        return null
      },
      stale: () => !isLatest(),
    },
  )
}

const subtitleText = ref<HTMLTextAreaElement | null>(null)

// at 秒目（無ければ再生位置）に字幕を入れて、文字の欄に移る。track を決めなければ、空いている段に入れる
async function onAddSubtitle(at?: number, track?: string) {
  if (addSubtitle(at, track)) await focusSubtitleText()
}

// 字幕を選んで、文字の欄に移る
async function onEditSubtitle(key: string) {
  onSelect(key)
  await focusSubtitleText()
}

async function focusSubtitleText() {
  panelOpen.value = true
  await nextTick()
  subtitleText.value?.focus()
}

function setSubtitleText(event: Event) {
  const clip = selectedSubtitle.value
  if (clip) updateSubtitle(clip.key, { ...clip, text: (event.target as HTMLTextAreaElement).value })
}

function setSubtitleAt(event: Event) {
  const clip = selectedSubtitle.value
  if (clip) updateSubtitle(clip.key, { ...clip, at: snap(Math.min(Math.max(numberOf(event), 0), MAX_MOVIE_SECONDS - clip.seconds)) })
}

function setSubtitleSeconds(event: Event) {
  const clip = selectedSubtitle.value
  if (!clip) return
  updateSubtitle(clip.key, { ...clip, seconds: snap(Math.min(Math.max(numberOf(event), MIN_CLIP_SECONDS), MAX_MOVIE_SECONDS - clip.at)) })
}

// ほかの画面に移ったら止める。戻ってきたら、使っている素材・動画がまだあるかを確かめる
watch(tab, (next) => {
  if (next === 'project') void checkSources()
  else preview.pause()
})

// 削除した・元に戻したとき（下の知らせが変わる）と、使う素材・動画が変わったとき（⌘Z で戻ったものも）にも確かめる
watch([() => notice.value?.id, () => sourceUrls.value.join('\n')], () => {
  if (tab.value === 'project') void checkSources()
})

// タイムラインに落とされたもの（一覧の項目か、ファイル）を、落とした位置に足す
async function onDrop(seconds: number, item: DragItem | null, files: File[]) {
  const place = { at: seconds }
  if (item?.type === 'asset') await addAsset(item.asset, place)
  else if (item?.type === 'video') await addCandidateById(item.videoId, place)
  else if (item?.type === 'beat') await addBeat(item.beatId, place)
  else if (files.length > 0) await uploadFiles(files, place)
}

// 一覧の項目をドラッグし始めたら、タイムラインに渡すものを載せる
function onDragStart(event: DragEvent, item: DragItem) {
  if (event.dataTransfer) writeDragItem(event.dataTransfer, item)
}

// タイムラインに足すものの一覧。'media' は映像（できあがった動画と素材の画像・動画）、'audio' は音声（素材の音声とビート）。
// 操作の行の左のボタンで開き、もう一度押すと閉じる。閉じていれば null
const source = ref<'media' | 'audio' | null>(null)
const sourcesElement = ref<HTMLElement | null>(null)
watch(source, (next) => {
  if (next === 'audio') void loadBeats()
  else if (next === 'media') void reloadVideos()
})

// 'media' の一覧で、素材とできあがった動画のどちらを出すか。欄を閉じて開き直しても、足しても、選んだほうを保つ
const mediaList = ref<'assets' | 'videos'>('assets')
// いま出している映像の一覧。できあがった動画が1本も無ければ、切り替えを出さずに素材だけにする。音声の一覧・閉じているときは null
const mediaShown = computed(() => {
  if (source.value !== 'media') return null
  return candidates.value.length > 0 ? mediaList.value : 'assets'
})
const videosBox = ref<HTMLElement | null>(null)

// 切り替えのボタンはそれぞれの一覧の中にあるので、出した一覧の同じボタンにキーボードの位置を移す
async function chooseMedia(next: 'assets' | 'videos') {
  mediaList.value = next
  await nextTick()
  const box = next === 'videos' ? videosBox.value : assetGridBox.value
  box?.querySelector<HTMLElement>('.movie-media-switch [aria-pressed="true"]')?.focus()
}

function toggleSource(next: 'media' | 'audio') {
  if (source.value === next) source.value = null
  else openSource(next)
}

// 足すものの一覧を開き、上に数値の欄が出ていても一覧の頭が見えるところまでスクロールする
function openSource(next: 'media' | 'audio') {
  source.value = next
  panelOpen.value = true
  void nextTick(() => sourcesElement.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}

// Timeline の下の欄のスクロール。足すと数値の欄が開いても、一覧の見えている位置を保つ
const panelBody = ref<HTMLElement | null>(null)
const assetGridBox = ref<HTMLElement | null>(null)
const listScroll = useSourceListScroll(panelBody, sourcesElement, assetGridBox)
watch([addedKey, selectedKey], ([added], [addedBefore]) => {
  const isNew = added !== addedBefore
  // 字幕を入れたときは、文字の欄に移る（onAddSubtitle）
  if (isNew && selectedSubtitle.value) return
  listScroll.keepList(isNew)
})
// アップロードすると、素材の一覧を作り直す
watch(uploadCount, listScroll.holdGrid)
// 一覧を替えたときと、パネルを中身に合わせた高さに戻したときは、位置を保つための余白を残さない
watch([mediaShown, source, () => panelResize.height.value === null], listScroll.clearRoom)

// Timeline のクリップを押して選んだら、数値の欄を見せる。つなぎ目や空いたところには数値の欄が無いので動かさない
function onSelect(key: string | null) {
  select(key)
  if (selectedVideo.value || selectedAudio.value || selectedSubtitle.value || selectedTrack.value) listScroll.showTop()
}

// ファイルを選ぶ欄。ブラウザーの標準のボタンは隠し、表示言語に合わせたボタンから開く
const fileInput = ref<HTMLInputElement | null>(null)
const accept = computed(() => (source.value === 'audio' ? ACCEPT_AUDIO : ACCEPT))

function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  void uploadFiles([...(input.files ?? [])], insertPlace.value ?? undefined)
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}

// 選んでいるクリップの数値の欄。入れた値は 0.1 秒にそろえ、使える範囲に収める
function numberOf(event: Event): number {
  return Number((event.target as HTMLInputElement).value)
}

function setVideoStart(event: Event) {
  const clip = selectedVideo.value
  if (!clip || clip.source.sourceSeconds === null) return
  const start = snap(Math.min(Math.max(numberOf(event), 0), clip.source.sourceSeconds - MIN_CLIP_SECONDS))
  const seconds = snap(Math.min(clip.seconds, clip.source.sourceSeconds - start))
  updateVideo(clip.key, { ...clip, start, seconds })
}

function setVideoSeconds(event: Event) {
  const clip = selectedVideo.value
  if (!clip) return
  const limit = clip.source.sourceSeconds === null ? MAX_MOVIE_SECONDS : clip.source.sourceSeconds - clip.start
  updateVideo(clip.key, { ...clip, seconds: snap(Math.min(Math.max(numberOf(event), MIN_CLIP_SECONDS), limit)) })
}

// 選んでいる写真・動画の拡大率（%）を変える。まだ決めていなければ、画面いっぱいに広げて真ん中を映すところから
function setClipZoom(event: Event) {
  const clip = selectedVideo.value
  if (clip) updateVideo(clip.key, { ...clip, framing: zoomFraming(clip.framing ?? DEFAULT_FRAMING, numberOf(event) / 100) })
}

// 選んでいる写真・動画を、画面いっぱいに（余白なく）広げて真ん中を映す
function fillFrame() {
  const clip = selectedVideo.value
  if (clip) updateVideo(clip.key, { ...clip, framing: { ...DEFAULT_FRAMING } })
}

// 選んでいる写真・動画を、全体を収める映し方（余りは黒）に戻す
function resetClipFraming() {
  const clip = selectedVideo.value
  if (clip) updateVideo(clip.key, { ...clip, framing: null })
}

function setAudioAt(event: Event) {
  const clip = selectedAudio.value
  if (clip) updateAudio(clip.key, { ...clip, at: snap(Math.min(Math.max(numberOf(event), 0), MAX_MOVIE_SECONDS)) })
}

function setAudioStart(event: Event) {
  const clip = selectedAudio.value
  if (!clip) return
  const start = snap(Math.min(Math.max(numberOf(event), 0), clip.sourceSeconds - MIN_CLIP_SECONDS))
  updateAudio(clip.key, { ...clip, start, seconds: snap(Math.min(clip.seconds, clip.sourceSeconds - start)) })
}

function setAudioSeconds(event: Event) {
  const clip = selectedAudio.value
  if (!clip) return
  updateAudio(clip.key, { ...clip, seconds: snap(Math.min(Math.max(numberOf(event), MIN_CLIP_SECONDS), clip.sourceSeconds - clip.start)) })
}

function setAudioRepeat(repeat: number) {
  const clip = selectedAudio.value
  if (clip) updateAudio(clip.key, repeatAudio(clip, repeat))
}

function setAudioVolume(event: Event) {
  const clip = selectedAudio.value
  if (clip) updateAudio(clip.key, { ...clip, volume: numberOf(event) })
}

// ---- Timeline の右クリックのメニュー

// 開いているメニュー。押した位置（秒）と画面の位置、押したクリップのキー、押した字幕の段の id。閉じていれば null
const contextMenu = ref<{ seconds: number; x: number; y: number; clipKey: string | null; trackId: string | null } | null>(null)
// メニューを開いた位置がつなぎ目の上なら、その後ろのクリップ
const contextJoin = computed(() => (contextMenu.value ? joinAt(videoClips.value, contextMenu.value.seconds) : null))

function onContext(seconds: number, clipKey: string | null, x: number, y: number, trackId: string | null) {
  seek(seconds)
  if (clipKey) select(clipKey)
  contextMenu.value = { seconds: playhead.value, x, y, clipKey, trackId }
}

// 足すものの一覧を開いて見せ、選んだものを at の位置に足すようにする
function addHere(place: { at: number; split?: boolean }, tab: 'media' | 'audio') {
  insertPlace.value = place
  openSource(tab)
}

function onContextInsertVideo() {
  if (!contextMenu.value) return
  // 音声・ビートの一覧を開いていたら、映像の一覧に替える
  addHere({ at: contextMenu.value.seconds, split: true }, 'media')
}

function onContextPlaceAudio() {
  if (!contextMenu.value) return
  addHere({ at: contextMenu.value.seconds }, 'audio')
}

function onContextTransition(transition: MovieTransition) {
  if (contextJoin.value) setTransition(contextJoin.value.key, transition)
  else splitWithTransition(transition)
}

// 選んでいる映像のクリップの位置と、その前後のクリップ。
// つなぎ目の切り替えは、つなぎ目の後ろのクリップの transition・transitionSeconds に持つ
const selectedVideoIndex = computed(() => videoClips.value.findIndex((clip) => clip.key === selectedVideo.value?.key))
const previousVideo = computed(() => (selectedVideoIndex.value > 0 ? (videoClips.value[selectedVideoIndex.value - 1] ?? null) : null))
const nextVideo = computed(() => (selectedVideoIndex.value >= 0 ? (videoClips.value[selectedVideoIndex.value + 1] ?? null) : null))
// 選んでいるクリップの前後のつなぎ目。in は前のクリップからこのクリップへ、out はこのクリップから次のクリップへ
const selectedJoins = computed(() => {
  const clip = selectedVideo.value
  if (!clip) return []
  const joins: { side: 'in' | 'out'; previous: VideoClip; next: VideoClip }[] = []
  if (previousVideo.value) joins.push({ side: 'in', previous: previousVideo.value, next: clip })
  if (nextVideo.value) joins.push({ side: 'out', previous: clip, next: nextVideo.value })
  return joins
})

// key のクリップの前のつなぎ目の切り替えを、選んだものにする
function onJoinTransition(key: string, event: Event) {
  setTransition(key, (event.target as HTMLSelectElement).value as MovieTransition)
}

// key のクリップの前のつなぎ目の切り替えの長さを、選んだものにする（空は標準）
function onJoinSeconds(key: string, event: Event) {
  const value = (event.target as HTMLSelectElement).value
  setTransitionSeconds(key, value === '' ? null : Number(value))
}

function onContextRemove() {
  if (contextMenu.value?.clipKey) remove(contextMenu.value.clipKey)
}

// 字幕の段の空いたところで開いたならその段に、ほかのところなら空いている段に入れる
function onContextAddSubtitle() {
  if (!contextMenu.value) return
  const { seconds, clipKey, trackId } = contextMenu.value
  void onAddSubtitle(seconds, clipKey ? undefined : (trackId ?? undefined))
}

function onContextPlay() {
  if (!preview.playing.value) preview.toggle()
}

// タイムライン全体をクリアする。知らせの「元に戻す」は、⌘Z と同じ履歴で戻す。
// あとから別の編集をしたら、それを戻してしまわないよう、知らせを消す
function clearTimeline() {
  moreMenu.value = null
  preview.pause()
  const isLatest = clearAll()
  showUndo(
    { en: 'Cleared the whole timeline', ja: 'タイムライン全体をクリアしました' },
    {
      undo: () => {
        onUndo()
        return null
      },
      stale: () => !isLatest(),
    },
  )
}

// ←→ で再生位置を動かす幅（秒）。Shift を付けると大きく動かす
const ARROW_SECONDS = SNAP_SECONDS
const ARROW_SHIFT_SECONDS = 1

// キー。←→ で再生位置を動かす（押しっぱなしでも動く）、スペースで再生・停止、Delete/Backspace で選んだクリップを外す、
// S で再生位置で分ける、T で字幕を入れる、Esc で選ぶのをやめる。⌘・Ctrl との組み合わせは、元に戻す・やり直すだけに使う。
// 入力欄・つまみ・選択欄にいるときは効かせない。ボタンにいるときは、←→ だけを効かせる
function onKey(event: KeyboardEvent) {
  if (tab.value !== 'project' || event.defaultPrevented) return
  if (event.ctrlKey || event.metaKey) {
    onHistoryKey(event)
    return
  }
  if (event.altKey) return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, select, textarea, audio, [contenteditable="true"], dialog')) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    // 右クリックのメニューは開いた位置に対するものなので、開いているあいだは動かさない
    if (contextMenu.value) return
    event.preventDefault()
    const step = event.shiftKey ? ARROW_SHIFT_SECONDS : ARROW_SECONDS
    onSeek(snap(playhead.value + (event.key === 'ArrowRight' ? step : -step)))
    return
  }
  if (event.repeat || target?.closest('button')) return
  if (event.key === ' ') {
    event.preventDefault()
    preview.toggle()
  } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedKey.value) {
    event.preventDefault()
    remove(selectedKey.value)
  } else if (event.key.toLowerCase() === 's') {
    splitAtPlayhead()
  } else if (event.key.toLowerCase() === 't') {
    event.preventDefault()
    void onAddSubtitle()
  } else if (event.key === 'Escape') {
    if (transitionMenu.value) transitionMenu.value = null
    else if (moreMenu.value) moreMenu.value = null
    else select(null)
  }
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

// 中身の終わりまでが一度に見える倍率にして、頭から見せる。パネルを閉じていれば、幅を測れるよう先に開く
const timeline = ref<InstanceType<typeof MovieTimeline> | null>(null)
// いまの内容で書き出せるか
const canMake = computed(() => !exporting.value && !busy.value && problem.value === null)
const contentEnd = computed(() => timelineEnd(videoClips.value, audioClips.value, subtitles.value))

async function showAll() {
  panelOpen.value = true
  await nextTick()
  if (!timeline.value) return
  setZoom(fitZoomPercent(contentEnd.value, timeline.value.viewWidth()))
  timeline.value.scrollToStart()
}

onMounted(() => {
  void checkSources()
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', onOutsidePointer)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('pointerdown', onOutsidePointer)
})

const ORIENTATION_LABELS = {
  horizontal: { en: 'Horizontal (16:9)', ja: '横（16:9）' },
  vertical: { en: 'Vertical (9:16)', ja: '縦（9:16）' },
} as const
</script>

<template>
  <section
    :class="['movie-page', { 'panel-open': panelOpen }]"
    :style="{ '--movie-panel-height': `${bottomPanelHeight}px` }"
  >
    <div :class="['movie-workspace', orientation, { exporting: exportOpen }]">
      <!-- 左の列。名前・向きと、作成のボタン（もとの音は Timeline の映像の見出しで変える） -->
      <div class="movie-side">
        <div class="project-head">
          <a href="#/projects" @click.prevent="go('projects')">{{ t({ en: '‹ Projects', ja: '‹ 作品' }) }}</a>
          <ProjectSaveState />
        </div>
        <label>
          {{ t({ en: 'Title', ja: '名前' }) }}
          <input v-model="title" type="text" maxlength="200" :placeholder="t(UNTITLED_PROJECT)" />
        </label>
        <label>
          {{ t({ en: 'Orientation', ja: '向き' }) }}
          <select v-model="orientation">
            <option v-for="(label, value) in ORIENTATION_LABELS" :key="value" :value="value">{{ t(label) }}</option>
          </select>
        </label>
        <!-- 足した動画・画像の向きが合わないときの知らせ。向きは勝手に変えない -->
        <p v-if="misfitMedia" class="note movie-misfit" role="status">
          {{
            misfitMedia === 'horizontal'
              ? t({ en: 'This is horizontal. In a vertical frame, the top and bottom stay empty.', ja: '横の映像です。縦の画面では上下が空きます。' })
              : t({ en: 'This is vertical. In a horizontal frame, the left and right stay empty.', ja: '縦の映像です。横の画面では左右が空きます。' })
          }}
          <button type="button" class="link" @click="orientation = misfitMedia">
            {{ misfitMedia === 'horizontal' ? t({ en: 'Switch to horizontal', ja: '横にする' }) : t({ en: 'Switch to vertical', ja: '縦にする' }) }}
          </button>
          <button type="button" class="link" @click="dismissMisfit">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
        </p>
        <button type="button" :disabled="!canMake" :aria-busy="exporting" @click="startExport">
          {{ exporting ? t({ en: 'Exporting…', ja: '書き出し中…' }) : t({ en: 'Export', ja: '書き出す' }) }}
        </button>
        <p v-if="!exportOpen && (exporting || exported.length > 0)">
          <button type="button" class="link" @click="exportOpen = true">
            {{
              exporting
                ? t({ en: 'See progress', ja: '進み具合を見る' })
                : t({ en: `Exported videos (${exported.length})`, ja: `作った動画（${exported.length}本）` })
            }}
          </button>
        </p>
        <p v-if="problem && (videoClips.length > 0 || audioClips.length > 0)" class="note">{{ t(problem) }}</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </div>

      <div class="movie-stage">
        <!-- プレビュー。再生位置のコマを出す -->
        <div :class="['movie-preview', orientation]">
          <!-- 動画も写真も、掴んで動かすと映す位置が、ホイールで拡大率が変わる -->
          <video
            v-show="preview.current.value && !preview.imageUrl.value && !preview.missing.value"
            ref="previewVideo"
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
          <!-- 字幕。できあがる動画と同じ位置・大きさになるよう、プレビューの大きさに対する割合で置く -->
          <p
            v-for="{ clip, track } in captions"
            :key="clip.key"
            :class="['movie-caption', { selected: clip.key === selectedKey }]"
            :style="captionDrag.captionStyle(clip, track)"
            :title="t({ en: 'Drag to move the subtitle', ja: '掴んで動かすと、字幕の場所を変えられます' })"
            @pointerdown="captionDrag.onPointerDown($event, clip)"
            @pointermove="captionDrag.onPointerMove($event, clip)"
            @pointerup="captionDrag.onPointerUp"
            @pointercancel="captionDrag.onPointerUp"
          >
            <span :style="captionDrag.bandStyle(clip, track)">{{ clip.text.trim() }}</span>
          </p>
          <div v-if="preview.missing.value" class="movie-preview-empty">{{ t({ en: 'This file no longer exists', ja: 'この素材のファイルがありません' }) }}</div>
          <div v-else-if="!preview.current.value" class="movie-preview-empty">
            <template v-if="videoClips.length === 0">
              {{ t({ en: 'No clips yet', ja: 'まだクリップがありません' }) }}
              <button type="button" class="quiet-button" @click="openSource('media')">{{ t({ en: 'Choose assets', ja: '素材を選ぶ' }) }}</button>
            </template>
            <template v-else>{{ t({ en: 'End', ja: '終わり' }) }}</template>
          </div>
        </div>
      </div>

      <!-- 書き出しの欄。開いたまま編集を続けられる -->
      <ExportPanel v-if="exportOpen" :can-make="canMake" />
    </div>

    <!-- 画面の下に貼り付けるパネル。再生・編集の操作、Timeline、選んでいるクリップの数値、タイムラインに足すもの。
         左上のボタンで開け閉めし、閉じると操作の行だけを残す -->
    <div
      ref="bottomPanel"
      class="movie-bottom-panel"
      :style="panelOpen && panelResize.height.value !== null ? { height: `${panelResize.height.value}px`, maxHeight: 'none' } : undefined"
    >
      <!-- 上の縁のつまみ。上に引っ張ると大きく、下に引っ張ると小さくなる。ダブルクリックで中身に合わせた高さに戻す -->
      <div
        v-show="panelOpen"
        class="movie-panel-resizer"
        role="separator"
        aria-orientation="horizontal"
        :title="t({ en: 'Drag to resize (double-click to reset)', ja: 'ドラッグで高さを変える（ダブルクリックで戻す）' })"
        @pointerdown="panelResize.start"
        @dblclick="panelResize.reset"
      />
      <!-- 再生・編集の操作。ボタンは記号だけにして、説明は重ねたときに出す -->
      <div class="movie-toolbar" role="toolbar" :aria-label="t({ en: 'Timeline tools', ja: 'タイムラインの操作' })">
        <button
          type="button"
          class="plain"
          :title="panelOpen ? t({ en: 'Close the panel', ja: 'パネルを閉じる' }) : t({ en: 'Open the panel', ja: 'パネルを開く' })"
          :aria-label="panelOpen ? t({ en: 'Close the panel', ja: 'パネルを閉じる' }) : t({ en: 'Open the panel', ja: 'パネルを開く' })"
          :aria-expanded="panelOpen"
          @click="panelOpen = !panelOpen"
        >
          <span aria-hidden="true">{{ panelOpen ? '▾' : '▴' }}</span>
        </button>
        <!-- 足すものの一覧を開く。映像（できあがった動画・素材の画像・動画）と音声（素材の音声・ビート） -->
        <button
          type="button"
          :class="['plain', 'movie-source-button', { selected: source === 'media' }]"
          :title="t({ en: 'Videos & images', ja: '動画・画像' })"
          :aria-label="t({ en: 'Videos & images', ja: '動画・画像' })"
          :aria-pressed="source === 'media'"
          @click="toggleSource('media')"
        >
          <AssetsIcon :size="18" />
        </button>
        <button
          type="button"
          :class="['plain', 'movie-source-button', { selected: source === 'audio' }]"
          :title="t({ en: 'Audio & beats', ja: '音声・ビート' })"
          :aria-label="t({ en: 'Audio & beats', ja: '音声・ビート' })"
          :aria-pressed="source === 'audio'"
          @click="toggleSource('audio')"
        >
          <span aria-hidden="true">♪</span>
        </button>
        <button
          type="button"
          :class="['movie-play', { playing: preview.playing.value }]"
          :title="preview.playing.value ? t({ en: 'Stop (Space)', ja: '停止（スペース）' }) : t({ en: 'Play (Space)', ja: '再生（スペース）' })"
          :aria-label="preview.playing.value ? t({ en: 'Stop', ja: '停止' }) : t({ en: 'Play', ja: '再生' })"
          @click="preview.toggle()"
        >
          <span aria-hidden="true">{{ preview.playing.value ? '■' : '▶' }}</span>
        </button>
        <span class="movie-time">{{ formatClock(playhead, true) }} / {{ formatClock(total, true) }}</span>
        <button
          type="button"
          class="plain"
          :title="t({ en: 'Undo (⌘Z / Ctrl+Z)', ja: '元に戻す（⌘Z / Ctrl+Z）' })"
          :aria-label="t({ en: 'Undo', ja: '元に戻す' })"
          :disabled="!canUndo"
          @click="onUndo"
        >
          <span aria-hidden="true">↶</span>
        </button>
        <button
          type="button"
          class="plain"
          :title="t({ en: 'Redo (⇧⌘Z / Ctrl+Y)', ja: 'やり直す（⇧⌘Z / Ctrl+Y）' })"
          :aria-label="t({ en: 'Redo', ja: 'やり直す' })"
          :disabled="!canRedo"
          @click="onRedo"
        >
          <span aria-hidden="true">↷</span>
        </button>
        <!-- ✂ は再生位置で分ける。▾ は切り替えの効果の一覧を開く（分けて入れる。つなぎ目を選んでいればその効果を変える） -->
        <span class="movie-split">
          <button
            type="button"
            class="plain"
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
            class="plain movie-split-more"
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
                :class="['plain', { current: menuLength === length }]"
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
                :class="['plain', { current: selectedJoin?.transition === option.value }]"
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
          class="plain"
          :title="t({ en: 'Add a subtitle at the playhead (T)', ja: '再生位置に字幕を入れる（T）' })"
          :aria-label="t({ en: 'Add a subtitle', ja: '字幕を入れる' })"
          @click="onAddSubtitle()"
        >
          <span aria-hidden="true">✎</span>
        </button>
        <button
          type="button"
          class="plain"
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
          class="plain"
          :disabled="contentEnd === 0"
          :title="t({ en: 'Fit the whole timeline', ja: '全体を表示' })"
          :aria-label="t({ en: 'Fit the whole timeline', ja: '全体を表示' })"
          @click="showAll"
        >
          <span aria-hidden="true">⟷</span>
        </button>
        <button
          type="button"
          class="plain"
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
          class="plain"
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
          class="plain movie-more-button"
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
            class="plain danger"
            :disabled="videoClips.length === 0 && audioClips.length === 0"
            @click="clearTimeline"
          >
            {{ t({ en: 'Clear the whole timeline', ja: 'タイムライン全体をクリア' }) }}
          </button>
        </div>
      </div>

      <MovieTimeline
        v-show="panelOpen"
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
        @seek="onSeek"
        @select="onSelect"
        @update-video="updateVideo"
        @update-audio="updateAudio"
        @update-subtitle="updateSubtitle"
        @move-video="moveVideo"
        @drop="onDrop"
        @context="onContext"
        @add-subtitle="onAddSubtitle"
        @edit-subtitle="onEditSubtitle"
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
          @insert-video="onContextInsertVideo"
          @place-audio="onContextPlaceAudio"
          @add-subtitle="onContextAddSubtitle"
          @split="splitAtPlayhead"
          @transition="onContextTransition"
          @remove="onContextRemove"
          @make="startExport"
          @close="contextMenu = null"
        />
      </Teleport>

      <!-- Timeline の下。数値の欄と足すものの一覧は、ここだけでスクロールし、上の操作の行と Timeline は動かさない -->
      <div ref="panelBody" class="movie-panel-body">
        <!-- 選んでいるクリップを数値で直す -->
        <div v-if="panelOpen && selectedVideo" class="movie-inspector" role="group" :aria-label="t({ en: 'Selected clip', ja: '選んでいるクリップ' })">
          <strong>🎬 {{ selectedVideo.source.title }}</strong>
          <label v-if="selectedVideo.source.sourceSeconds !== null">
            {{ t({ en: 'Start in source (s)', ja: 'もとの何秒目から' }) }}
            <input type="number" min="0" step="0.1" :value="selectedVideo.start" @change="setVideoStart" />
          </label>
          <label>
            {{ t({ en: 'Length (s)', ja: '長さ（秒）' }) }}
            <input type="number" :min="MIN_CLIP_SECONDS" step="0.1" :value="selectedVideo.seconds" @change="setVideoSeconds" />
          </label>
          <button v-if="selectedVideo.source.sourceSeconds !== null" type="button" class="plain" :disabled="missingUrls.has(selectedVideo.source.url)" @click="repickRange(selectedVideo)">
            {{ t({ en: 'Choose the part on a big screen', ja: '大きく開いて選び直す' }) }}
          </button>
          <!-- 写真・動画の映し方。プレビューで掴んで動かしても変わる -->
          <label>
            {{ t({ en: 'Zoom', ja: '拡大' }) }}
            <input
              type="range"
              min="100"
              :max="MAX_IMAGE_ZOOM * 100"
              step="5"
              :value="Math.round((selectedVideo.framing?.zoom ?? 1) * 100)"
              @input="setClipZoom"
            />
            {{ selectedVideo.framing ? `${Math.round(selectedVideo.framing.zoom * 100)}%` : t({ en: 'Fit', ja: '全体' }) }}
          </label>
          <button type="button" class="plain" @click="fillFrame">
            {{ t({ en: 'Fill the frame', ja: '画面いっぱいに広げる' }) }}
          </button>
          <button type="button" class="plain" :disabled="!selectedVideo.framing" @click="resetClipFraming">
            {{ t({ en: 'Show the whole picture', ja: '全体を収める' }) }}
          </button>
          <span class="hint">{{
            t({
              en: 'Drag the picture in the preview to choose what to show; scroll to zoom.',
              ja: 'プレビューの映像を掴んで動かすと映す位置を、ホイールで拡大・縮小を変えられます。',
            })
          }}</span>
          <span v-if="selectedVideo.source.sourceSeconds !== null" class="hint">
            {{ t({ en: `Source: ${formatClock(selectedVideo.source.sourceSeconds, true)}`, ja: `もとの長さ: ${formatClock(selectedVideo.source.sourceSeconds, true)}` }) }}
          </span>
          <!-- このクリップの前後のつなぎ目の切り替え。前（後ろ）にクリップが無ければ、その行は出さない -->
          <fieldset v-if="previousVideo || nextVideo" class="movie-joins">
            <legend>{{ t({ en: 'Transitions at the joins', ja: 'つなぎ目の切り替え' }) }}</legend>
            <template v-for="join in selectedJoins" :key="join.next.key">
              <div class="movie-join-row">
                <span class="movie-join-route">
                  <span class="movie-join-clip" :title="join.previous.source.title">{{ join.previous.source.title }}</span>
                  <span aria-hidden="true">→</span>
                  <span class="movie-join-clip" :title="join.next.source.title">{{ join.next.source.title }}</span>
                  <small>{{ t(join.side === 'in' ? { en: '(into this clip)', ja: '（このクリップの始まり）' } : { en: '(out of this clip)', ja: '（このクリップの終わり）' }) }}</small>
                </span>
                <label>
                  {{ t({ en: 'Effect', ja: '効果' }) }}
                  <select :value="join.next.transition" @change="onJoinTransition(join.next.key, $event)">
                    <optgroup v-for="group in TRANSITION_GROUPS" :key="group.label.en" :label="t(group.label)">
                      <option v-for="option in group.options" :key="option.value" :value="option.value">{{ t(option.label) }}</option>
                    </optgroup>
                  </select>
                </label>
                <label>
                  {{ t({ en: 'Length', ja: '長さ' }) }}
                  <select
                    :value="join.next.transitionSeconds ?? ''"
                    :disabled="join.next.transition === 'none'"
                    @change="onJoinSeconds(join.next.key, $event)"
                  >
                    <option v-for="length in TRANSITION_LENGTHS" :key="length ?? 'standard'" :value="length ?? ''">
                      {{ t(transitionLengthLabel(length, join.next.transition)) }}
                    </option>
                  </select>
                </label>
                <span v-if="joinShortened(join.previous, join.next)" class="hint">
                  {{
                    t({
                      en: `The clips are short, so it becomes ${joinSeconds(join.previous, join.next)}s (up to half the shorter clip).`,
                      ja: `クリップが短いので ${joinSeconds(join.previous, join.next)}秒になります（短いほうのクリップの半分まで）。`,
                    })
                  }}
                </span>
              </div>
            </template>
          </fieldset>
        </div>
        <div v-else-if="panelOpen && selectedSubtitle" class="movie-inspector" role="group" :aria-label="t({ en: 'Selected subtitle', ja: '選んでいる字幕' })">
          <strong>✎ {{ t({ en: 'Subtitle', ja: '字幕' }) }}</strong>
          <label class="movie-subtitle-text">
            {{ t({ en: 'Text', ja: '文字' }) }}
            <textarea
              ref="subtitleText"
              rows="2"
              :maxlength="MAX_SUBTITLE_LENGTH"
              :value="selectedSubtitle.text"
              :placeholder="t({ en: 'Type the subtitle (Enter for a new line)', ja: '字幕の文字を入力（Enter で改行）' })"
              @input="setSubtitleText"
            />
          </label>
          <label>
            {{ t({ en: 'Position (s)', ja: '出す位置（秒）' }) }}
            <input type="number" min="0" step="0.1" :value="selectedSubtitle.at" @change="setSubtitleAt" />
          </label>
          <label>
            {{ t({ en: 'Length (s)', ja: '長さ（秒）' }) }}
            <input type="number" :min="MIN_CLIP_SECONDS" step="0.1" :value="selectedSubtitle.seconds" @change="setSubtitleSeconds" />
          </label>
          <label v-if="subtitleTracks.length > 1">
            {{ t({ en: 'Track', ja: '段' }) }}
            <select :value="selectedSubtitle.track" @change="setSubtitleTrack">
              <option v-for="track in subtitleTracks" :key="track.id" :value="track.id">{{ trackName(track) }}</option>
            </select>
          </label>
          <span class="movie-subtitle-place">
            {{ t({ en: 'Place:', ja: '場所:' }) }}
            {{
              selectedSubtitle.position
                ? t({
                    en: `${Math.round(selectedSubtitle.position.x * 100)}% across, ${Math.round(selectedSubtitle.position.y * 100)}% down`,
                    ja: `横 ${Math.round(selectedSubtitle.position.x * 100)}%・縦 ${Math.round(selectedSubtitle.position.y * 100)}%`,
                  })
                : t({ en: 'same as the track', ja: '段と同じ' })
            }}
            <button type="button" class="plain" :disabled="!selectedSubtitle.position" @click="resetSubtitlePosition">
              {{ t({ en: 'Back to the track\'s place', ja: '段の場所に戻す' }) }}
            </button>
            <button type="button" class="plain" :disabled="!selectedSubtitle.position" @click="usePlaceForTrack(selectedSubtitle)">
              {{ t({ en: 'Use this place for the whole track', ja: 'この場所を段全体に使う' }) }}
            </button>
          </span>
          <span class="hint">{{
            t({
              en: 'Drag the subtitle in the preview to move it. Drag the clip on the timeline to change when it shows.',
              ja: 'プレビューの字幕を掴んで動かすと、場所を変えられます。Timeline のクリップをドラッグすると、出す時間を変えられます。',
            })
          }}</span>
          <!-- 見た目は字幕ごとではなく、段ごとに1つ -->
          <SubtitleTrackFields
            v-if="subtitleTrack"
            :track="subtitleTrack"
            :name="trackName(subtitleTrack)"
            :orientation="orientation"
            :removable="subtitleTracks.length > 1"
            @update="updateSubtitleTrack"
            @remove="deleteTrack(subtitleTrack)"
          />
        </div>
        <div v-else-if="panelOpen && selectedTrack" class="movie-inspector" role="group" :aria-label="t({ en: 'Selected subtitle track', ja: '選んでいる字幕の段' })">
          <SubtitleTrackFields
            :track="selectedTrack"
            :name="trackName(selectedTrack)"
            :orientation="orientation"
            :removable="subtitleTracks.length > 1"
            @update="updateSubtitleTrack"
            @remove="deleteTrack(selectedTrack)"
          />
        </div>
        <div v-else-if="panelOpen && selectedAudio" class="movie-inspector" role="group" :aria-label="t({ en: 'Selected clip', ja: '選んでいるクリップ' })">
          <strong>🎵 {{ selectedAudio.title }}</strong>
          <label>
            {{ t({ en: 'Position (s)', ja: '置く位置（秒）' }) }}
            <input type="number" min="0" step="0.1" :value="selectedAudio.at" @change="setAudioAt" />
          </label>
          <label>
            {{ t({ en: 'Start in source (s)', ja: 'もとの何秒目から' }) }}
            <input type="number" min="0" step="0.1" :value="selectedAudio.start" @change="setAudioStart" />
          </label>
          <label>
            {{ t({ en: 'Length of one play (s)', ja: '1回分の長さ（秒）' }) }}
            <input type="number" :min="MIN_CLIP_SECONDS" step="0.1" :value="selectedAudio.seconds" @change="setAudioSeconds" />
          </label>
          <label>
            {{ t({ en: 'Repeat', ja: '繰り返す回数' }) }}
            <span class="movie-repeat">
              <button
                type="button"
                class="plain"
                :disabled="selectedAudio.repeat <= 1"
                :aria-label="t({ en: 'One fewer time', ja: '1回減らす' })"
                @click="setAudioRepeat(selectedAudio.repeat - 1)"
              >
                −
              </button>
              <input
                type="number"
                min="1"
                :max="MAX_AUDIO_REPEAT"
                step="1"
                :value="selectedAudio.repeat"
                @change="setAudioRepeat(numberOf($event))"
              />
              <button
                type="button"
                class="plain"
                :disabled="selectedAudio.repeat >= MAX_AUDIO_REPEAT"
                :aria-label="t({ en: 'One more time', ja: '1回増やす' })"
                @click="setAudioRepeat(selectedAudio.repeat + 1)"
              >
                +
              </button>
            </span>
          </label>
          <span class="hint">
            {{
              t({
                en: `Plays up to the length of the audio file (${formatClock(selectedAudio.sourceSeconds, true)}) each time · total ${audioLength(selectedAudio).toFixed(1)} s`,
                ja: `1回分は音声ファイルの長さ（${formatClock(selectedAudio.sourceSeconds, true)}）まで・合計${audioLength(selectedAudio).toFixed(1)}秒`,
              })
            }}
          </span>
          <label class="movie-volume">
            {{ t({ en: 'Volume', ja: '音量' }) }}
            <span>
              <input type="range" min="0" max="2" step="0.05" :value="selectedAudio.volume" @input="setAudioVolume" />
              {{ Math.round(selectedAudio.volume * 100) }}%
            </span>
          </label>
        </div>

        <!-- タイムラインに足すもの -->
        <div v-show="panelOpen && source !== null" ref="sourcesElement" class="movie-sources">
          <!-- 右クリックのメニューで選んだ位置に足すとき。やめると、映像は最後・音声は再生位置に足す -->
          <p v-if="insertPlace" class="movie-insert-at" role="status">
            📍
            {{
              t({
                en: `Adding at ${formatClock(insertPlace.at, true)} on the timeline`,
                ja: `Timeline の ${formatClock(insertPlace.at, true)} に足します`,
              })
            }}
            <!-- 挿入する映像の前後のつなぎ目（2か所）に入れる切り替え。音声には使わない -->
            <label v-if="insertPlace.split" class="movie-insert-transition">
              {{ t({ en: 'Transition before and after', ja: '前後の切り替え' }) }}
              <select v-model="insertPlace.transition">
                <option :value="undefined">{{ t({ en: 'Cut (no effect)', ja: 'カット（効果なし）' }) }}</option>
                <template v-for="group in TRANSITION_GROUPS" :key="group.label.en">
                  <optgroup v-if="group.options.some((option) => option.value !== 'none')" :label="t(group.label)">
                    <template v-for="option in group.options" :key="option.value">
                      <option v-if="option.value !== 'none'" :value="option.value">{{ t(option.label) }}</option>
                    </template>
                  </optgroup>
                </template>
              </select>
            </label>
            <button type="button" class="link" @click="insertPlace = null">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
          </p>
          <p v-if="busy" class="movie-adding" role="status">{{ t({ en: 'Adding…', ja: '追加中…' }) }}</p>
          <input ref="fileInput" class="visually-hidden" type="file" multiple tabindex="-1" aria-hidden="true" :accept="accept" @change="onFiles" />

          <!-- できあがった動画。切り替えと本数の行のすぐ下に、カードを並べる -->
          <div v-show="mediaShown === 'videos'" ref="videosBox" class="movie-videos">
            <div class="movie-videos-head">
              <MovieMediaSwitch selected="videos" @choose="chooseMedia" />
              <small>{{ t({ en: `${candidates.length} ${candidates.length === 1 ? 'video' : 'videos'}`, ja: `${candidates.length}本` }) }}</small>
            </div>
            <ul class="movie-candidates">
              <li
                v-for="candidate in candidates"
                :key="candidate.video.id"
                draggable="true"
                @dragstart="onDragStart($event, { type: 'video', videoId: candidate.video.id })"
              >
                <span class="movie-candidate-thumb-box">
                  <SavedVideoThumbnail :class="['movie-candidate-thumb', candidate.video.orientation]" :video="candidate.video" />
                </span>
                <span class="movie-candidate-text">
                  <span class="movie-candidate-title" :title="candidate.title">{{ candidate.title }}</span>
                  <span class="movie-candidate-meta">{{ t(candidate.label) }}・{{ formatDuration(candidate.video.duration_seconds) }}</span>
                </span>
                <button type="button" class="link" :disabled="busy" @click="addCandidate(candidate, insertPlace ?? undefined)">{{ t({ en: 'Add', ja: '追加' }) }}</button>
              </li>
            </ul>
          </div>

          <!-- 素材。見出し（映像は切り替え）・アップロード・画像を出す長さは、一覧の件数・再読み込みと同じ1行に並べ、そのすぐ下にサムネイルを出す -->
          <div v-show="mediaShown !== 'videos'" ref="assetGridBox">
            <AssetGrid
              v-if="source !== null"
              :key="`${source}-${uploadCount}`"
              action="pick"
              draggable
              :kind="source === 'audio' ? 'audio' : ['image', 'video']"
              @pick="addAsset($event, insertPlace ?? undefined)"
            >
              <template #head>
                <MovieMediaSwitch v-if="source === 'media' && candidates.length > 0" selected="assets" @choose="chooseMedia" />
                <h4 v-else>{{ source === 'audio' ? t({ en: 'Audio in assets', ja: '素材の音声' }) : t({ en: 'Images & videos in assets', ja: '素材の画像・動画' }) }}</h4>
                <button type="button" class="plain" :disabled="busy" @click="fileInput?.click()">
                  {{ source === 'audio' ? t({ en: 'Upload audio', ja: '音声をアップロード' }) : t({ en: 'Upload images or videos', ja: '画像・動画をアップロード' }) }}
                </button>
                <!-- 画像を足すときに出す長さ。アップロード・追加・ドラッグのどれで足しても使う -->
                <label v-if="source === 'media'" class="movie-image-seconds">
                  {{ t({ en: 'Show images for', ja: '画像を出す長さ' }) }}
                  <input
                    type="number"
                    :min="MIN_CLIP_SECONDS"
                    :max="MAX_MOVIE_SECONDS"
                    :step="SNAP_SECONDS"
                    :value="imageSeconds"
                    @change="imageSeconds = imageSecondsOf(($event.target as HTMLInputElement).valueAsNumber)"
                  />
                  {{ t({ en: 'seconds', ja: '秒' }) }}
                </label>
              </template>
            </AssetGrid>
          </div>

          <template v-if="source === 'audio'">
            <h4>{{ t({ en: 'Beats', ja: 'ビート' }) }}</h4>
            <p v-if="beats.length === 0" class="placeholder">{{ t({ en: 'No saved beats yet.', ja: '保存したビートはまだありません。' }) }}</p>
            <ul v-else class="movie-beats">
              <li v-for="beat in beats" :key="beat.id" draggable="true" @dragstart="onDragStart($event, { type: 'beat', beatId: beat.id })">
                <span>{{ beat.name }}</span>
                <button type="button" class="link" :disabled="busy" @click="addBeat(beat.id, insertPlace ?? undefined)">{{ t({ en: 'Add', ja: '追加' }) }}</button>
              </li>
            </ul>
          </template>
        </div>
      </div>
    </div>

    <!-- 長い動画を足すときと、選び直すときの「使うところを選ぶ」画面。
         ほかの画面に移っている間は開かず（開くとその画面を押せなくなる）、戻ってきたら開く -->
    <RangePicker
      v-if="picking && tab === 'project'"
      :key="picking.id"
      :url="picking.url"
      :title="picking.title"
      :seconds="picking.seconds"
      :initial="picking.initial"
      :max-ranges="picking.maxRanges"
      @close="picking.done"
    />
  </section>
</template>
