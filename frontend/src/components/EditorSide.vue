<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useProjectAiState } from '../composables/useProjectAiState.ts'
import { useProjectExport } from '../composables/useProjectExport.ts'
import { useProjectScript } from '../composables/useProjectScript.ts'
import { trackNameOf } from '../modules/movie.ts'
import { TEXT_LABELS } from '../modules/textLook.ts'
import { readableSubtitles } from '../modules/voice.ts'
import AppIcon from './AppIcon.vue'
import ExportPanel from './ExportPanel.vue'
import JoinFields from './JoinFields.vue'
import MusicInspector from './MusicInspector.vue'
import SceneInspector from './SceneInspector.vue'
import ScriptPanel from './ScriptPanel.vue'
import SpeechAi from './SpeechAi.vue'
import SubtitleTrackFields from './SubtitleTrackFields.vue'
import TextInspector from './TextInspector.vue'

// 編集の画面の右。選んだもの（文字・場面・音楽・つなぎ目・字幕の段）の設定。何も選んでいなければ、作品全体の設定か、書き出しの欄。
// 狭い画面では下に畳んで置き、上の行を押すと開く
defineProps<{ canMake: boolean }>()
const emit = defineEmits<{ removeTrack: [id: string]; listen: [] }>()

const {
  videoClips,
  audioClips,
  subtitles,
  subtitleTracks,
  orientation,
  originalVolume,
  selectedKey,
  selectedVideo,
  selectedAudio,
  selectedSubtitle,
  selectedFixed,
  selectedTrack,
  selectedJoin,
  total,
  problem,
  updateSubtitleTrack,
  muteAll,
} = useMovieEditor()
const { panelOpen: exportOpen, exported } = useProjectExport()
const { sheetOpen, aiPanel } = useEditorPanels()
const { script: aiScript, movieWait } = useProjectAiState()
const { startScript } = useProjectScript()
const { t } = useLocale()

const exportShown = computed(() => exportOpen.value && selectedKey.value === null)
// 出しているAIの欄。何かを選んだら、選んだものの設定を先に出す
const aiShown = computed(() => (selectedKey.value === null && !exportShown.value ? aiPanel.value : null))
const readable = computed(() => readableSubtitles(videoClips.value, subtitles.value))

function openScript() {
  startScript()
  aiPanel.value = 'script'
}

// 台本だけがある作品（作り始めたばかり）は、台本の欄から始める
aiPanel.value = aiScript.value && videoClips.value.length === 0 ? 'script' : null
const joinPrevious = computed(() => {
  const index = videoClips.value.findIndex((clip) => clip.key === selectedJoin.value?.key)
  return videoClips.value[index - 1] ?? null
})
const muted = computed(() => originalVolume.value === 0 && videoClips.value.every((clip) => (clip.volume ?? 0) === 0))
const seconds = computed(() => Math.round(total.value * 10) / 10)

// 狭い画面で、畳んだ行に出す名前
const heading = computed(() => {
  if (exportShown.value) return t({ en: 'Export', ja: '書き出し' })
  if (aiShown.value === 'script') return t({ en: 'AI video', ja: 'AIの動画' })
  if (aiShown.value === 'speech') return t({ en: 'AI voice', ja: 'AIの声' })
  if (selectedSubtitle.value) return t(TEXT_LABELS.subtitle)
  if (selectedFixed.value) return t(TEXT_LABELS[selectedFixed.value.role])
  if (selectedVideo.value) {
    const number = videoClips.value.findIndex((clip) => clip.key === selectedKey.value) + 1
    return t({ en: `Scene ${number}`, ja: `場面${number}` })
  }
  if (selectedAudio.value) return selectedAudio.value.speech ? t({ en: 'Voice', ja: '声' }) : t({ en: 'Music', ja: '音楽' })
  if (selectedJoin.value) return t({ en: 'Between scenes', ja: '場面のつなぎ' })
  if (selectedTrack.value) return t({ en: 'Subtitle track', ja: '字幕の段' })
  return t({ en: 'Project', ja: '作品' })
})

// 狭い画面では、場面や音楽を選んだときと、書き出したときに開く。
// 文字は、左の行で打っている間じゃまにならないよう、開かない。選ぶのをやめたら畳む
watch([selectedKey, exportShown, aiShown], () => {
  if (exportShown.value || aiShown.value || selectedVideo.value || selectedAudio.value || selectedJoin.value || selectedTrack.value) sheetOpen.value = true
  else sheetOpen.value = false
})

// 場面などをタップして開くと、同じタップのクリックが少し遅れて届き、指の下に出てきた設定のボタンを押してしまう。
// 開いたすぐあとは、押せないようにする（狭い画面だけ。CSS の .opening）
const OPENING_MS = 400
const opening = ref(false)
let openingTimer: ReturnType<typeof setTimeout> | undefined
watch(sheetOpen, (open) => {
  clearTimeout(openingTimer)
  opening.value = open
  if (open) openingTimer = setTimeout(() => (opening.value = false), OPENING_MS)
})
onBeforeUnmount(() => clearTimeout(openingTimer))
onMounted(() => {
  if (aiShown.value) sheetOpen.value = true
})

// ほかのものを選んだら、上から見せる
const body = ref<HTMLElement | null>(null)
watch(selectedKey, async () => {
  await nextTick()
  if (body.value) body.value.scrollTop = 0
})
</script>

<template>
  <aside :class="['editor-side', { open: sheetOpen, opening }]" :aria-label="t({ en: 'Settings of the selection', ja: '選んだものの設定' })">
    <button type="button" class="side-handle" :aria-expanded="sheetOpen" @click="sheetOpen = !sheetOpen">
      <span>{{ t({ en: `Settings: ${heading}`, ja: `${heading}の設定` }) }}</span>
      <AppIcon :name="sheetOpen ? 'chevron-down' : 'chevron-right'" />
    </button>
    <div ref="body" class="side-body">
      <ExportPanel v-if="exportShown" :can-make="canMake" />
      <ScriptPanel v-else-if="aiShown === 'script' && aiScript" />
      <template v-else-if="aiShown === 'speech'">
        <div class="export-head">
          <h2>{{ t({ en: 'Read all subtitles aloud', ja: '字幕をすべて読み上げる' }) }}</h2>
          <button type="button" class="button-quiet" @click="aiPanel = null">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
        </div>
        <SpeechAi :targets="readable" />
      </template>
      <TextInspector v-else-if="selectedSubtitle || selectedFixed" @remove-track="emit('removeTrack', $event)" />
      <SceneInspector v-else-if="selectedVideo" :key="selectedVideo.key" :clip="selectedVideo" />
      <MusicInspector v-else-if="selectedAudio" :key="selectedAudio.key" :clip="selectedAudio" @listen="emit('listen')" />
      <template v-else-if="selectedJoin && joinPrevious">
        <h2>{{ heading }}</h2>
        <p class="side-source">{{ joinPrevious.source.title }} <AppIcon name="chevron-right" :size="16" /> {{ selectedJoin.source.title }}</p>
        <JoinFields :previous="joinPrevious" :next="selectedJoin" :label="{ en: 'How to connect them', ja: 'つなぎ方' }" />
      </template>
      <template v-else-if="selectedTrack">
        <h2>{{ heading }}</h2>
        <SubtitleTrackFields
          :track="selectedTrack"
          :name="t(trackNameOf(selectedTrack))"
          :orientation="orientation"
          :removable="subtitleTracks.length > 1"
          @update="updateSubtitleTrack"
          @remove="emit('removeTrack', selectedTrack.id)"
        />
      </template>
      <template v-else>
        <h2>{{ heading }}</h2>
        <div class="side-field">
          <span class="side-label">{{ t({ en: 'Orientation', ja: '向き' }) }}</span>
          <div class="segments" role="group" :aria-label="t({ en: 'Orientation', ja: '向き' })">
            <button type="button" :aria-pressed="orientation === 'vertical'" @click="orientation = 'vertical'">{{ t({ en: 'Vertical (9:16)', ja: '縦（9:16）' }) }}</button>
            <button type="button" :aria-pressed="orientation === 'horizontal'" @click="orientation = 'horizontal'">{{ t({ en: 'Horizontal (16:9)', ja: '横（16:9）' }) }}</button>
          </div>
        </div>
        <div class="side-field">
          <span class="side-label">{{ t({ en: 'Length', ja: '長さ' }) }}<span>{{ t({ en: `${seconds}s`, ja: `${seconds}秒` }) }}</span></span>
        </div>
        <label class="side-check">
          <input type="checkbox" :checked="muted" @change="muteAll(($event.target as HTMLInputElement).checked)" />
          {{ t({ en: 'Mute all original sound in this video', ja: 'この動画のもとの音をすべて消す' }) }}
        </label>
        <p v-if="problem && (videoClips.length > 0 || audioClips.length > 0)" class="hint">{{ t(problem) }}</p>
        <button v-if="exported.length > 0" type="button" class="button wide" @click="exportOpen = true">
          {{ t({ en: `See exported videos (${exported.length})`, ja: `作った動画（${exported.length}本）を見る` }) }}
        </button>
        <!-- 台本のある作品と、まだ場面の無い作品だけに出す -->
        <button v-if="aiScript || videoClips.length === 0" type="button" class="button wide" @click="openScript">
          {{
            movieWait
              ? t({ en: 'AI is making a video…', ja: 'AIが動画を作っています…' })
              : aiScript
                ? t({ en: 'See the script for AI', ja: 'AIの台本を見る' })
                : t({ en: 'Have AI make a video…', ja: 'AIに動画を作ってもらう…' })
          }}
        </button>
      </template>
    </div>
  </aside>
</template>
