<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useProjectAiState } from '../composables/useProjectAiState.ts'
import { useSceneDrag } from '../composables/useSceneDrag.ts'
import {
  type AudioClip,
  FIXED_TEXT_ROLES,
  type FixedTextRole,
  fixedKey,
  overlappingSubtitleKeys,
  subtitleEnd,
  type SubtitleClip,
  trackNameOf,
  type VideoClip,
  videoStarts,
} from '../modules/movie.ts'
import { slotInScene, subtitlesByScene } from '../modules/scenes.ts'
import { TEXT_LABELS, maxLengthOf } from '../modules/textLook.ts'
import { voiceDiffers } from '../modules/voice.ts'
import AppIcon from './AppIcon.vue'
import StillFrame from './StillFrame.vue'
import SubtitleLine from './SubtitleLine.vue'

// 編集の画面の左。作品の中身を、台本のように上から下へ並べる。
// 「ずっと出すもの」（タイトル・アーティスト名・下の文字・音楽）と「流れ」（場面と、その場面で始まる字幕）
const {
  videoClips,
  audioClips,
  subtitles,
  subtitleTracks,
  fixedTexts,
  writingTrack,
  selectedKey,
  missingUrls,
  playhead,
  total,
  select,
  seek,
  updateSubtitle,
  updateFixedText,
  addFixedText,
  insertSubtitle,
  nextSubtitle,
  pasteLines,
  joinToPrevious,
  moveVideo,
} = useMovieEditor()
const { openSource, openMusic, aiPanel } = useEditorPanels()
const { waits, sceneWait } = useProjectAiState()
const { t } = useLocale()

function secondsLabel(seconds: number): string {
  const rounded = Math.round(seconds * 10) / 10
  return t({ en: `${rounded}s`, ja: `${rounded}秒` })
}

// ---- ずっと出すもの

const FIXED_ROWS = computed(() => FIXED_TEXT_ROLES.map((role) => ({ role, fixed: fixedTexts.value.find((item) => item.role === role) ?? null })))
const list = ref<HTMLElement | null>(null)

async function startFixed(role: FixedTextRole) {
  addFixedText(role)
  await nextTick()
  list.value?.querySelector<HTMLElement>(`[data-fixed="${role}"]`)?.focus()
}

function onFixedKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key !== 'Escape' && (event.key !== 'Enter' || event.shiftKey)) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).blur()
}

function isMissing(clip: AudioClip): boolean {
  return missingUrls.value.has(clip.url)
}

const hasMusic = computed(() => audioClips.value.some((clip) => !clip.speech))
const readingAll = computed(() => waits.value.some((wait) => wait.kind === 'voice'))

function openSpeech() {
  select(null)
  aiPanel.value = 'speech'
}

// ---- 流れ

const starts = computed(() => videoStarts(videoClips.value))
const overlapping = computed(() => overlappingSubtitleKeys(subtitles.value))
const flow = computed(() => {
  const { scenes, rest } = subtitlesByScene(videoClips.value, subtitles.value)
  return {
    scenes: videoClips.value.map((clip, index) => ({
      clip,
      subtitles: scenes[index] ?? [],
      // 書き足せるところ。無ければ「字幕を書く…」を出さない
      slot: slotInScene(videoClips.value, subtitles.value, writingTrack.value, index),
    })),
    rest,
  }
})
// 段が2つ以上あるときだけ、字幕の行に段の名前を出す
const trackNames = computed(() =>
  subtitleTracks.value.length > 1 ? new Map(subtitleTracks.value.map((track) => [track.id, t(trackNameOf(track))])) : null,
)

const lines = new Map<string, InstanceType<typeof SubtitleLine>>()

function setLine(key: string, line: unknown) {
  if (line) lines.set(key, line as InstanceType<typeof SubtitleLine>)
  else lines.delete(key)
}

// key の字幕の行で打てるようにする
async function writeAt(key: string, caret?: number) {
  await nextTick()
  lines.get(key)?.focus(caret)
}

// 選んだ字幕が、プレビューに出ているようにする
function pick(clip: SubtitleClip) {
  select(clip.key)
  if (playhead.value < clip.at || playhead.value >= subtitleEnd(clip)) seek(clip.at)
}

async function startLine(index: number) {
  const slot = slotInScene(videoClips.value, subtitles.value, writingTrack.value, index)
  const clip = slot && insertSubtitle(slot)
  if (clip) await writeAt(clip.key)
}

async function onNext(clip: SubtitleClip) {
  const next = nextSubtitle(clip)
  if (next) await writeAt(next.key)
}

async function onJoin(clip: SubtitleClip) {
  const joined = joinToPrevious(clip)
  if (joined) await writeAt(joined.key, joined.caret)
}

async function onPaste(clip: SubtitleClip, head: string, pasted: string[], tail: string) {
  const last = pasteLines(clip, head, pasted, tail)
  await writeAt(last.key, last.key === clip.key ? undefined : last.text.length)
}

// 空のまま行を離れたら消す。右の欄に移ったときと、窓を切り替えただけのときは残す
function onLeave(key: string) {
  setTimeout(() => {
    const text = subtitles.value.find((item) => item.key === key) ?? fixedTexts.value.find((item) => fixedKey(item.role) === key)
    if (!text || text.text.trim() !== '' || selectedKey.value !== key) return
    if (!document.hasFocus() || document.activeElement?.closest('.editor-side, .subtitle-line.selected, .always-row.selected')) return
    select(null)
  })
}

// ---- 場面

function pickScene(clip: VideoClip, index: number) {
  select(clip.key)
  const start = starts.value[index] ?? 0
  if (playhead.value < start || playhead.value >= start + clip.seconds) seek(start)
}

const sceneList = ref<HTMLElement | null>(null)
const { dragging, start: startDrag } = useSceneDrag(
  () => [...(sceneList.value?.querySelectorAll<HTMLElement>(':scope > .scene') ?? [])],
  () => list.value,
  moveVideo,
)

function sceneName(index: number): string {
  return t({ en: `Scene ${index + 1}`, ja: `場面${index + 1}` })
}

// 空いたところを押すと、選ぶのをやめる
function onBlankDown(event: PointerEvent) {
  if (event.button === 0 && event.target === event.currentTarget) select(null)
}
</script>

<template>
  <section ref="list" class="editor-contents" :aria-label="t({ en: 'Contents', ja: '中身' })" @pointerdown="onBlankDown">
    <h2 class="contents-heading">{{ t({ en: 'Always shown', ja: 'ずっと出すもの' }) }}</h2>
    <ul class="always-list">
      <li v-for="{ role, fixed } in FIXED_ROWS" :key="role">
        <button v-if="!fixed" type="button" class="contents-add" @click="startFixed(role)"><AppIcon name="plus" :size="16" />{{ t(TEXT_LABELS[role]) }}</button>
        <label v-else :class="['always-row', { selected: selectedKey === fixedKey(role) }]">
          <span>{{ t(TEXT_LABELS[role]) }}</span>
          <textarea
            rows="1"
            :data-fixed="role"
            :value="fixed.text"
            :maxlength="maxLengthOf(role)"
            :placeholder="t({ en: 'Write here…', ja: 'ここに書く…' })"
            @focus="select(fixedKey(role))"
            @input="updateFixedText({ ...fixed, text: ($event.currentTarget as HTMLTextAreaElement).value })"
            @keydown="onFixedKey"
            @blur="onLeave(fixedKey(role))"
          />
        </label>
      </li>
      <li v-for="clip in audioClips" :key="clip.key">
        <button type="button" :class="['always-row', { selected: selectedKey === clip.key, missing: isMissing(clip) }]" @click="select(clip.key)">
          <span>{{ clip.speech ? t({ en: 'Voice', ja: '声' }) : t({ en: 'Music', ja: '音楽' }) }}</span>
          <span class="always-title"><AppIcon v-if="isMissing(clip)" name="triangle-alert" :size="16" />{{ isMissing(clip) ? t({ en: 'No file: ', ja: 'ファイルがありません: ' }) : '' }}{{ clip.title }}</span>
        </button>
      </li>
      <li v-if="!hasMusic">
        <button type="button" class="contents-add" @click="openMusic()"><AppIcon name="plus" :size="16" />{{ t({ en: 'Music', ja: '音楽' }) }}</button>
      </li>
      <li v-if="subtitles.some((clip) => clip.text.trim() !== '')">
        <button type="button" class="contents-add" @click="openSpeech">
          <AppIcon name="audio-lines" :size="16" />
          {{ readingAll ? t({ en: 'Making the voice…', ja: '読み上げの声を作っています…' }) : t({ en: 'Read all subtitles with an AI voice', ja: '字幕をすべてAIの声で読み上げる' }) }}
        </button>
      </li>
    </ul>

    <h2 class="contents-heading">
      {{ t({ en: 'Flow', ja: '流れ' }) }}
      <span v-if="total > 0">{{ t({ en: `${secondsLabel(total)} in all`, ja: `全部で${secondsLabel(total)}` }) }}</span>
    </h2>
    <ol ref="sceneList" class="scene-list">
      <li
        v-for="({ clip, subtitles: sceneSubtitles, slot }, index) in flow.scenes"
        :key="clip.key"
        :class="[
          'scene',
          {
            selected: selectedKey === clip.key,
            missing: missingUrls.has(clip.source.url),
            moving: dragging?.index === index,
            'drop-before': dragging?.slot === index,
            'drop-after': dragging?.slot === videoClips.length && index === videoClips.length - 1,
          },
        ]"
      >
        <button
          type="button"
          class="scene-picture"
          :aria-label="sceneName(index)"
          :aria-pressed="selectedKey === clip.key"
          :title="t({ en: `${clip.source.title} — drag to reorder (Alt+↑↓)`, ja: `${clip.source.title}（掴むと並べ替え。Alt＋↑↓でも動きます）` })"
          @pointerdown="startDrag($event, index, () => pickScene(clip, index))"
          @keydown.enter.prevent="pickScene(clip, index)"
        >
          <AppIcon v-if="missingUrls.has(clip.source.url)" name="triangle-alert" />
          <img v-else-if="clip.source.sourceSeconds === null" :src="clip.source.url" alt="" draggable="false" />
          <StillFrame v-else :url="clip.source.url" :seconds="clip.start" />
        </button>
        <div class="scene-body">
          <button type="button" class="scene-head" tabindex="-1" @click="pickScene(clip, index)">
            <span>{{ sceneName(index) }}</span>
            <span v-if="missingUrls.has(clip.source.url)" class="scene-missing">{{ t({ en: 'No file', ja: 'ファイルがありません' }) }}</span>
            <span v-if="sceneWait(clip.key)" class="scene-waiting">{{ t({ en: 'AI is making it', ja: 'AIで作成中' }) }}</span>
            <span>{{ secondsLabel(clip.seconds) }}</span>
          </button>
          <ul>
            <SubtitleLine
              v-for="subtitle in sceneSubtitles"
              :key="subtitle.key"
              :ref="(line) => setLine(subtitle.key, line)"
              :clip="subtitle"
              :selected="selectedKey === subtitle.key"
              :track-name="trackNames?.get(subtitle.track) ?? null"
              :overlapping="overlapping.has(subtitle.key)"
              :differs="voiceDiffers(subtitle, audioClips)"
              @pick="pick(subtitle)"
              @input="updateSubtitle(subtitle.key, { ...subtitle, text: $event })"
              @next="onNext(subtitle)"
              @join="onJoin(subtitle)"
              @paste="(head, pasted, tail) => onPaste(subtitle, head, pasted, tail)"
              @leave="onLeave(subtitle.key)"
            />
            <li v-if="slot">
              <button type="button" class="subtitle-draft" @click="startLine(index)">{{ t({ en: 'Write a subtitle…', ja: '字幕を書く…' }) }}</button>
            </li>
          </ul>
        </div>
      </li>
    </ol>
    <!-- どの場面にもかからない字幕（映像の終わりより後ろに置いたものなど） -->
    <template v-if="flow.rest.length > 0">
      <h2 class="contents-heading">{{ t({ en: 'Subtitles outside the scenes (not in the video)', ja: '場面の外の字幕（動画には出ません）' }) }}</h2>
      <ul class="rest-list">
        <SubtitleLine
          v-for="subtitle in flow.rest"
          :key="subtitle.key"
          :ref="(line) => setLine(subtitle.key, line)"
          :clip="subtitle"
          :selected="selectedKey === subtitle.key"
          :track-name="trackNames?.get(subtitle.track) ?? null"
          :overlapping="overlapping.has(subtitle.key)"
          :differs="voiceDiffers(subtitle, audioClips)"
          @pick="pick(subtitle)"
          @input="updateSubtitle(subtitle.key, { ...subtitle, text: $event })"
          @next="onNext(subtitle)"
          @join="onJoin(subtitle)"
          @paste="(head, pasted, tail) => onPaste(subtitle, head, pasted, tail)"
          @leave="onLeave(subtitle.key)"
        />
      </ul>
    </template>
    <button type="button" class="scene-add" @click="openSource('media')">{{ t({ en: 'Add a scene', ja: '場面を足す' }) }}</button>
  </section>
</template>
