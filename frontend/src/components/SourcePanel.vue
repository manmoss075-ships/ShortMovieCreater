<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useBeatVisit } from '../composables/useBeatVisit.ts'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { renderSavedBeat } from '../composables/useSavedBeat.ts'
import { useSceneImport } from '../composables/useSceneImport.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { ACCEPT, ACCEPT_AUDIO } from '../modules/asset.ts'
import { type DragItem, writeDragItem } from '../modules/dragItem.ts'
import { formatClock, imageSecondsOf, MAX_MOVIE_SECONDS, MIN_CLIP_SECONDS, SNAP_SECONDS, TRANSITION_GROUPS } from '../modules/movie.ts'
import { formatDuration } from '../modules/video.ts'
import { SHOW_YOUTUBE_IMPORT } from '../modules/youtube.ts'
import type { Asset, BeatSummary, YoutubeImportJob } from '../types/api.ts'
import AppIcon from './AppIcon.vue'
import AssetGrid from './AssetGrid.vue'
import MovieMediaSwitch from './MovieMediaSwitch.vue'
import SavedVideoThumbnail from './SavedVideoThumbnail.vue'
import YoutubeImport from './YoutubeImport.vue'

// 作品に足すものの一覧。左の列に、中身の代わりに出す。
// 場面（できあがった動画・素材の画像と動画・ファイル・YouTube）か、音声（素材の音声・ファイル・ビート）。
// どれも、タイムラインを開いていれば、ドラッグして好きな位置に落とせる
const { candidates, insertPlace, imageSeconds, busy, error, beats, uploadCount, audioClips, addCandidate, addAsset, addBeat, addMusic, uploadFiles, uploadAudio, loadBeats } =
  useMovieEditor()
const { source, closeSource } = useEditorPanels()
const { reload: reloadVideos } = useVideoLibrary()
const { imports, importScene, dismiss } = useSceneImport()
const { openBeat } = useBeatVisit()
const { tab } = useNavigation()
const { t } = useLocale()

const list = computed(() => source.value?.list ?? 'media')
const isAudio = computed(() => list.value !== 'media')
// 音楽として足すとき。replaceKey があれば、入れ替える
const music = computed(() => (source.value?.list === 'music' ? { replaceKey: source.value.replaceKey } : null))
const replacing = computed(() => audioClips.value.find((clip) => clip.key === music.value?.replaceKey) ?? null)

const title = computed(() => {
  if (replacing.value) return t({ en: 'Change the music', ja: '別の曲にする' })
  if (music.value) return t({ en: 'Add music', ja: '音楽を足す' })
  return isAudio.value ? t({ en: 'Place audio', ja: '音声を置く' }) : t({ en: 'Add scenes', ja: '場面を足す' })
})

watch(
  isAudio,
  (audio) => {
    if (audio) void loadBeats()
    else void reloadVideos()
  },
  { immediate: true },
)
// Beat Editor でビートを作って戻ってきたら、一覧に出す
watch(tab, (next) => {
  if (next === 'project' && isAudio.value) void loadBeats()
})

// ---- 足す

const place = computed(() => insertPlace.value ?? undefined)
// 右クリックで決めた位置は、一覧を閉じたら忘れる。次に開いた一覧で、前の位置に足してしまわないように
onBeforeUnmount(() => (insertPlace.value = null))

// 音楽は1つ選べば終わりなので、足せたら中身に戻る。場面と音声は、続けて足せるよう開いたままにする
async function chooseAudio(asset: Asset) {
  if (!music.value) await addAsset(asset, place.value)
  else if (await addMusic(asset, music.value.replaceKey)) closeSource()
}

async function chooseBeat(id: string) {
  stopListening()
  if (!music.value) await addBeat(id, place.value)
  else if (await addBeat(id, undefined, music.value)) closeSource()
}

const fileInput = ref<HTMLInputElement | null>(null)

async function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
  const [first] = files
  if (!first) return
  if (!music.value) await uploadFiles(files, place.value)
  else if (await uploadAudio(first, music.value.replaceKey)) closeSource()
}

function onImportStarted(job: YoutubeImportJob) {
  youtubeOpen.value = false
  importScene(job, place.value)
}
const youtubeOpen = ref(false)

// 素材とできあがった動画のどちらを出すか。できあがった動画が無ければ、切り替えを出さずに素材だけにする
const mediaList = ref<'assets' | 'videos'>('assets')
const mediaShown = computed(() => (candidates.value.length > 0 ? mediaList.value : 'assets'))

function onDragStart(event: DragEvent, item: DragItem) {
  if (event.dataTransfer) writeDragItem(event.dataTransfer, item)
}

// ---- 足す前に、ビートを聴く

// 書き出している・鳴らしているビート
const listening = ref<{ id: string; ready: boolean } | null>(null)
let player: HTMLAudioElement | null = null

function stopListening() {
  if (player) {
    player.pause()
    URL.revokeObjectURL(player.src)
    player = null
  }
  listening.value = null
}

async function listen(beat: BeatSummary) {
  const stop = listening.value?.id === beat.id
  stopListening()
  if (stop) return
  const mine = { id: beat.id, ready: false }
  listening.value = mine
  error.value = ''
  try {
    const file = await renderSavedBeat(beat.id, () => ({ mode: 'repeat', times: 1 }))
    if (listening.value?.id !== beat.id) return
    player = new Audio(URL.createObjectURL(file))
    player.onended = stopListening
    listening.value = { id: beat.id, ready: true }
    await player.play()
  } catch {
    if (listening.value?.id !== beat.id) return
    stopListening()
    error.value = t({ en: 'Could not play this beat.', ja: 'このビートを鳴らせませんでした。' })
  }
}
onBeforeUnmount(stopListening)
</script>

<template>
  <section class="movie-sources" :aria-label="title">
    <header class="source-head">
      <button type="button" class="button-quiet" @click="closeSource"><AppIcon name="chevron-left" :size="16" />{{ t({ en: 'Back to contents', ja: '中身に戻る' }) }}</button>
      <h2>{{ title }}</h2>
    </header>
    <p v-if="music && !replacing" class="note">
      {{
        t({
          en: 'Plays from the start. If it is shorter than the video, it repeats.',
          ja: '動画の頭から鳴らします。動画より短ければ繰り返します。',
        })
      }}
    </p>

    <!-- 右クリックのメニューで選んだ位置に足すとき。やめると、場面は最後・音声は再生位置に足す -->
    <p v-if="insertPlace && !music" class="movie-insert-at" role="status">
      {{ t({ en: `Adding at ${formatClock(insertPlace.at, true)}`, ja: `${formatClock(insertPlace.at, true)} のところに足します` }) }}
      <!-- 挿入する映像の前後のつなぎ目（2か所）に入れる切り替え。音声には使わない -->
      <label v-if="insertPlace.split" class="movie-insert-transition">
        {{ t({ en: 'Transition before and after', ja: '前後の切り替え' }) }}
        <select v-model="insertPlace.transition">
          <option :value="undefined">{{ t({ en: 'Cut (no effect)', ja: 'カット（効果なし）' }) }}</option>
          <template v-for="group in TRANSITION_GROUPS" :key="group.label.en">
            <optgroup v-if="group.options.some((option) => option.value !== 'none')" :label="t(group.label)">
              <option v-for="option in group.options" :key="option.value" :value="option.value">{{ t(option.label) }}</option>
            </optgroup>
          </template>
        </select>
      </label>
      <button type="button" class="button-quiet inline" @click="insertPlace = null">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
    </p>
    <p v-if="busy" class="movie-adding" role="status">{{ t({ en: 'Adding…', ja: '追加中…' }) }}</p>

    <div class="source-actions">
      <button type="button" class="button" :disabled="busy" @click="fileInput?.click()">
        {{ isAudio ? t({ en: 'Choose an audio file', ja: '音声のファイルを選ぶ' }) : t({ en: 'Choose files', ja: 'ファイルを選ぶ' }) }}
      </button>
      <button v-if="!isAudio && SHOW_YOUTUBE_IMPORT" type="button" class="button" :aria-expanded="youtubeOpen" @click="youtubeOpen = !youtubeOpen">
        {{ t({ en: 'From YouTube', ja: 'YouTube から' }) }}
      </button>
      <input ref="fileInput" class="visually-hidden" type="file" :multiple="!music" tabindex="-1" aria-hidden="true" :accept="isAudio ? ACCEPT_AUDIO : ACCEPT" @change="onFiles" />
    </div>
    <div v-if="youtubeOpen && !isAudio" class="source-youtube script-form">
      <YoutubeImport use="scene" @started="onImportStarted" />
    </div>
    <ul v-if="!isAudio && imports.length > 0" class="source-imports">
      <li v-for="job in imports" :key="job.id">
        <span role="status">
          {{ job.status === 'failed' ? (job.error ?? t({ en: 'The import failed.', ja: '取り込めませんでした。' })) : t({ en: 'Importing from YouTube…', ja: 'YouTube から取り込み中…' }) }}
        </span>
        <button type="button" class="button-quiet" @click="dismiss(job.id)">{{ job.status === 'running' ? t({ en: 'Cancel', ja: 'やめる' }) : t({ en: 'Close', ja: '閉じる' }) }}</button>
      </li>
    </ul>

    <template v-if="!isAudio">
      <MovieMediaSwitch v-if="candidates.length > 0" :selected="mediaShown" @choose="mediaList = $event" />
      <ul v-if="mediaShown === 'videos'" class="movie-candidates">
        <li v-for="candidate in candidates" :key="candidate.video.id" draggable="true" @dragstart="onDragStart($event, { type: 'video', videoId: candidate.video.id })">
          <span class="movie-candidate-thumb-box">
            <SavedVideoThumbnail :class="['movie-candidate-thumb', candidate.video.orientation]" :video="candidate.video" />
          </span>
          <span class="movie-candidate-text">
            <span class="movie-candidate-title" :title="candidate.title">{{ candidate.title }}</span>
            <span class="movie-candidate-meta">{{ t(candidate.label) }}・{{ formatDuration(candidate.video.duration_seconds) }}</span>
          </span>
          <button type="button" class="button-quiet" :disabled="busy" @click="addCandidate(candidate, place)">{{ t({ en: 'Add', ja: '追加' }) }}</button>
        </li>
      </ul>
      <template v-else>
        <!-- 画像を足すときに出す長さ。アップロード・追加・ドラッグのどれで足しても使う -->
        <label class="movie-image-seconds">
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
        <AssetGrid :key="`media-${uploadCount}`" draggable :kind="['image', 'video']" @pick="addAsset($event, place)" />
      </template>
    </template>

    <template v-else>
      <div class="section-head">
        <h3>{{ t({ en: 'Your beats', ja: '自分で作ったビート' }) }}</h3>
        <button type="button" class="button-quiet" @click="openBeat(null)">{{ t({ en: 'Make a beat', ja: 'ビートを作る' }) }}</button>
      </div>
      <p v-if="beats.length === 0" class="placeholder">{{ t({ en: 'No saved beats yet.', ja: '保存したビートはまだありません。' }) }}</p>
      <ul v-else class="movie-beats">
        <li v-for="beat in beats" :key="beat.id" draggable="true" @dragstart="onDragStart($event, { type: 'beat', beatId: beat.id })">
          <button
            type="button"
            class="button"
            :aria-label="listening?.id === beat.id ? t({ en: `Stop ${beat.name}`, ja: `${beat.name}を止める` }) : t({ en: `Listen to ${beat.name}`, ja: `${beat.name}を聴く` })"
            @click="listen(beat)"
          >
            {{ listening?.id !== beat.id ? t({ en: 'Listen', ja: '聴く' }) : listening.ready ? t({ en: 'Stop', ja: '止める' }) : t({ en: 'Preparing…', ja: '準備中…' }) }}
          </button>
          <span class="beat-name">{{ beat.name }}<small>{{ formatDuration(beat.seconds) }}</small></span>
          <button type="button" class="button-quiet" :disabled="busy" @click="chooseBeat(beat.id)">{{ t({ en: 'Use', ja: '使う' }) }}</button>
        </li>
      </ul>
      <h3>{{ t({ en: 'Audio in assets', ja: '素材の音声' }) }}</h3>
      <AssetGrid :key="`audio-${uploadCount}`" draggable kind="audio" @pick="chooseAudio" />
    </template>
  </section>
</template>
