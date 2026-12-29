<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBeatVisit } from '../composables/useBeatVisit.ts'
import { isTextField, useEditCuts } from '../composables/useEditHistory.ts'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLayoutInfo } from '../composables/useLayoutInfo.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useMoviePreview } from '../composables/useMoviePreview.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectAi } from '../composables/useProjectAi.ts'
import { useProjectExport } from '../composables/useProjectExport.ts'
import { useUndoNotice } from '../composables/useUndoNotice.ts'
import { useFileDrop } from '../composables/useFileDrop.ts'
import { useFrameRest } from '../composables/useVideoFrames.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { useVisibleHeight } from '../composables/useVisibleHeight.ts'
import { snap, SNAP_SECONDS, trackNameOf } from '../modules/movie.ts'
import EditorBottom from './EditorBottom.vue'
import EditorContents from './EditorContents.vue'
import EditorHead from './EditorHead.vue'
import EditorSide from './EditorSide.vue'
import EditorStage from './EditorStage.vue'
import ProjectSaveProblem from './ProjectSaveProblem.vue'
import RangePicker from './RangePicker.vue'
import SourcePanel from './SourcePanel.vue'

// 作品の編集の画面。左に中身（台本のように並べた字幕と場面）、真ん中にプレビュー、右に選んだものの設定、下に再生と全体の帯
const {
  videoClips,
  audioClips,
  subtitleTracks,
  orientation,
  originalVolume,
  selectedKey,
  selectedVideo,
  picking,
  misfitMedia,
  playhead,
  busy,
  error,
  problem,
  missingUrls,
  sourceUrls,
  select,
  seek,
  remove,
  splitAtPlayhead,
  shiftScene,
  addSubtitle,
  removeSubtitleTrack,
  dismissMisfit,
  clearAll,
  undo,
  redo,
  cutHistory,
  checkSources,
  dropFiles,
} = useMovieEditor()
const { source, closeSource, textFocusKey, sheetOpen } = useEditorPanels()
const { load: loadLayoutInfo } = useLayoutInfo()
const { changed: changedBeat, checkVisit, replaceChanged, keepOld } = useBeatVisit()
const { tab } = useNavigation()
const { selected: playingVideo } = useVideoLibrary()
const { notice, show: showUndo } = useUndoNotice()
const { exporting, start: startExport } = useProjectExport()
const { notices: aiNotices, closeNotice } = useProjectAi()
const { t } = useLocale()

const preview = useMoviePreview(playhead, videoClips, audioClips, originalVolume, missingUrls)
// 再生している間は、コマをゆっくり取る（再生が途切れないように）
useFrameRest(() => preview.playing.value)
// 「使うところを選ぶ」画面や、作った動画を大きく再生する画面を開いたら、後ろのプレビューは止める
watch([picking, playingVideo], ([pick, video]) => {
  if (pick || video) preview.pause()
})

// 画面のどこにファイルを落としても足す。タイムラインの上だけは、落とした位置に足す（EditorBottom.vue）
useFileDrop(() => tab.value === 'project', (files) => void dropFiles(files))

const { onEditWheel } = useEditCuts(cutHistory)
const { height: visibleHeight, keyboard } = useVisibleHeight()

const canMake = computed(() => !exporting.value && !busy.value && problem.value === null)

// 書き出す。右の欄を書き出しに替えるため、選ぶのをやめる
function onMake() {
  if (!canMake.value) return
  select(null)
  void startExport()
}

// ---- 字幕

// at 秒目（無ければ再生位置）に字幕を入れて、右の文字の欄に移る。track を決めなければ、空いている段に入れる
function onAddSubtitle(at?: number, track?: string) {
  const clip = addSubtitle(at, track)
  if (clip) writeText(clip.key)
}

function onEditSubtitle(key: string) {
  select(key)
  writeText(key)
}

async function writeText(key: string) {
  textFocusKey.value = key
  // 狭い画面では、設定を下から出す（選んだときに畳むので、そのあとに）
  await nextTick()
  sheetOpen.value = true
}

// ---- 取り消せる、まとめて消す操作。知らせの「元に戻す」は、⌘Z と同じ履歴で戻す

function undoNotice(message: { en: string; ja: string }, isLatest: () => boolean) {
  showUndo(message, {
    undo: () => {
      undo()
      return null
    },
    stale: () => !isLatest(),
  })
}

// 段を、置いてある字幕ごと消す
function deleteTrack(id: string) {
  const track = subtitleTracks.value.find((item) => item.id === id)
  const isLatest = track && removeSubtitleTrack(id)
  if (!isLatest) return
  const name = t(trackNameOf(track))
  undoNotice({ en: `Deleted the "${name}" track`, ja: `字幕の段「${name}」を削除しました` }, isLatest)
}

function clearTimeline() {
  preview.pause()
  undoNotice({ en: 'Cleared the whole timeline', ja: 'タイムライン全体をクリアしました' }, clearAll())
}

// ---- 使っている素材・動画がまだあるか

// ほかの画面に移ったら止める。戻ってきたら確かめる
watch(tab, (next) => {
  if (next !== 'project') {
    preview.pause()
    return
  }
  void checkSources()
  void loadLayoutInfo()
  void checkVisit()
})

// 削除した・元に戻したとき（下の知らせが変わる）と、使う素材・動画が変わったとき（⌘Z で戻ったものも）にも確かめる
watch([() => notice.value?.id, () => sourceUrls.value.join('\n')], () => {
  if (tab.value === 'project') void checkSources()
})

// ---- キー

// ←→ で再生位置を動かす幅（秒）。Shift を付けると大きく動かす
const ARROW_SECONDS = SNAP_SECONDS
const ARROW_SHIFT_SECONDS = 1
// 左の中身の、押すと選ぶだけのボタン。選んだらすぐ Delete などが効くようにする
const PICK_BUTTONS = '.scene-picture, .scene-head, .always-row'
const bottom = ref<InstanceType<typeof EditorBottom> | null>(null)

// ⌘Z・Ctrl+Z で元に戻し、⇧⌘Z・Ctrl+Shift+Z・Ctrl+Y でやり直す。ほかの組み合わせはブラウザーに任せる。
// 文字を打つ欄では、欄の中の「元に戻す」（ブラウザーの標準の動き）に任せる
function onHistoryKey(event: KeyboardEvent) {
  if (event.altKey || bottom.value?.menuOpen() || isTextField(event.target)) return
  if (event.target instanceof HTMLElement && event.target.closest('dialog')) return
  const key = event.key.toLowerCase()
  if (key === 'z') {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
  } else if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault()
    redo()
  }
}

// Alt＋↑↓ で、選んだ場面を前後に動かす。並びが変わると要素が動いてフォーカスが外れるので、戻す
async function onShiftKey(event: KeyboardEvent) {
  if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || !selectedVideo.value) return
  event.preventDefault()
  const focused = document.activeElement
  shiftScene(selectedVideo.value.key, event.key === 'ArrowDown' ? 1 : -1)
  await nextTick()
  if (focused instanceof HTMLElement && focused !== document.activeElement) focused.focus()
  focused?.scrollIntoView({ block: 'nearest' })
}

// ←→ で再生位置を動かす（押しっぱなしでも動く）、スペースで再生・停止、Delete/Backspace で選んだものを消す、
// S で再生位置で分ける、T で字幕を入れる、Esc で選ぶのをやめる。⌘・Ctrl との組み合わせは、元に戻す・やり直すだけに使う。
// 入力欄・つまみ・選択欄にいるときは効かせない。ボタン（左の中身で選ぶためのものを除く）にいるときは、←→ と Alt＋↑↓ だけを効かせる
function onKey(event: KeyboardEvent) {
  if (tab.value !== 'project' || event.defaultPrevented) return
  if (event.ctrlKey || event.metaKey) {
    onHistoryKey(event)
    return
  }
  const target = event.target as HTMLElement | null
  if (isTextField(target) || target?.closest('input, select, audio, dialog') || bottom.value?.menuOpen()) return
  if (event.altKey) {
    void onShiftKey(event)
    return
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    const step = event.shiftKey ? ARROW_SHIFT_SECONDS : ARROW_SECONDS
    seek(snap(playhead.value + (event.key === 'ArrowRight' ? step : -step)))
    return
  }
  if (event.repeat || (target?.closest('button, summary, a') && !target.closest(PICK_BUTTONS))) return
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
    onAddSubtitle()
  } else if (event.key === 'Escape') {
    select(null)
  }
}

onMounted(() => {
  void checkSources()
  void loadLayoutInfo()
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  // 次に開く作品に、開いていた一覧や、文字の欄に移る頼みを持ち越さない
  closeSource()
  textFocusKey.value = null
  sheetOpen.value = false
})
</script>

<template>
  <section :class="['movie-page', { keyboard }]" :style="visibleHeight === null ? undefined : { '--editor-height': `${visibleHeight}px` }">
    <EditorHead :can-make="canMake" @make="onMake" />

    <div class="editor-main">
      <div class="editor-left">
        <SourcePanel v-if="source" />
        <EditorContents v-show="!source" />
      </div>

      <div class="editor-center">
        <EditorStage :preview="preview" :on-edit-wheel="onEditWheel" />
        <!-- 知らせは、プレビューの大きさを変えないよう、上に重ねて出す -->
        <div class="editor-notices">
          <ProjectSaveProblem />
          <p v-if="error" class="error" role="alert">
            {{ error }}
            <button type="button" class="button-quiet inline" @click="error = ''">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
          </p>
          <!-- AIに頼んだものの知らせ -->
          <p v-for="item in aiNotices" :key="item.id" role="status">
            {{ t(item.message) }}<template v-if="item.reason">{{ ' ' }}{{ t(item.reason) }}</template>
            <button v-if="item.action" type="button" class="button-quiet inline" @click="(item.action.run(), closeNotice(item.id))">{{ t(item.action.label) }}</button>
            <button type="button" class="button-quiet inline" @click="closeNotice(item.id)">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
          </p>
          <p v-if="busy && !source" role="status">{{ t({ en: 'Adding…', ja: '追加中…' }) }}</p>
          <p v-if="changedBeat" role="status">
            {{ t({ en: `You edited "${changedBeat.name}". Use the new sound?`, ja: `ビート「${changedBeat.name}」を直しました。作り直した音に入れ替えますか？` }) }}
            <button type="button" class="button-quiet inline" @click="replaceChanged">{{ t({ en: 'Replace', ja: '入れ替える' }) }}</button>
            <button type="button" class="button-quiet inline" @click="keepOld">{{ t({ en: 'Keep the old one', ja: '前のまま使う' }) }}</button>
          </p>
          <!-- 足した動画・画像の向きが合わないときの知らせ。向きは勝手に変えない -->
          <p v-if="misfitMedia" role="status">
            {{
              misfitMedia === 'horizontal'
                ? t({ en: 'This is horizontal. In a vertical frame, the top and bottom stay empty.', ja: '横の映像です。縦の画面では上下が空きます。' })
                : t({ en: 'This is vertical. In a horizontal frame, the left and right stay empty.', ja: '縦の映像です。横の画面では左右が空きます。' })
            }}
            <button type="button" class="button-quiet inline" @click="orientation = misfitMedia">
              {{ misfitMedia === 'horizontal' ? t({ en: 'Switch to horizontal', ja: '横にする' }) : t({ en: 'Switch to vertical', ja: '縦にする' }) }}
            </button>
            <button type="button" class="button-quiet inline" @click="dismissMisfit">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
          </p>
        </div>
      </div>

      <EditorSide :can-make="canMake" @remove-track="deleteTrack" @listen="preview.pause()" />
    </div>

    <EditorBottom ref="bottom" :preview="preview" :can-make="canMake" @add-subtitle="onAddSubtitle" @edit-subtitle="onEditSubtitle" @clear="clearTimeline" @make="onMake" />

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
