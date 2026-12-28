<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { formatSavedAt } from '../modules/asset.ts'
import { movieCandidateOf } from '../modules/movie.ts'
import { canEditWithAi, formatDuration, MAX_VIDEO_TITLE_LENGTH, VIDEO_KIND_LABELS, videoName } from '../modules/video.ts'
import type { Video } from '../types/api.ts'
import VideoEditForm from './VideoEditForm.vue'

// 作った動画を、一覧の上に重ねて大きく再生する。閉じると一覧の同じ位置に戻る
const props = defineProps<{ video: Video }>()
const emit = defineEmits<{ close: [] }>()

const { error, rename, remove } = useVideoLibrary()
const { videoClips, addCandidate, checkAgain } = useMovieEditor()
const { go } = useNavigation()
const { t } = useLocale()

const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())

// 種類・長さ・日付。名前が無い動画は日付を名前の代わりに出しているので、くり返さない
function meta(): string {
  const parts = [t(VIDEO_KIND_LABELS[props.video.kind]), formatDuration(props.video.duration_seconds)]
  if (props.video.title) parts.push(formatSavedAt(props.video.created_at))
  return parts.join(t({ en: ' · ', ja: '・' }))
}

// Movie の映像のトラックの最後に足して、Movie の画面を開く
const adding = ref(false)

async function addToMovie() {
  adding.value = true
  await addCandidate(movieCandidateOf(props.video))
  go('movie')
}

// ---- 名前を変える

const renaming = ref(false)
const newTitle = ref('')
const savingTitle = ref(false)
const titleInput = ref<HTMLInputElement | null>(null)
const renameButton = ref<HTMLButtonElement | null>(null)

async function startRename() {
  newTitle.value = props.video.title
  renaming.value = true
  await nextTick()
  titleInput.value?.select()
}

// 入力欄を閉じたら、キーボードの位置をボタンに戻す
async function closeRename() {
  renaming.value = false
  await nextTick()
  renameButton.value?.focus()
}

// 保存できなければ、直してやり直せるよう入力欄を開いたままにする
async function saveTitle() {
  if (savingTitle.value) return
  const title = newTitle.value.trim()
  if (title !== props.video.title) {
    savingTitle.value = true
    const ok = await rename(props.video.id, title)
    savingTitle.value = false
    if (!ok) return
  }
  await closeRename()
}

// Enter で保存し、Esc でやめる（ダイアログは閉じない）。
// 日本語の変換中の Enter・Esc は変換のためのものなので、何もしない（229 は、Safari で変換を確定した Enter）
function onRenameKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter') {
    event.preventDefault()
    void saveTitle()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    if (!savingTitle.value) void closeRename()
  }
}

// 名前の入力中は、変換をやめる Esc や、枠の外を押したことでは閉じない
function onCancel(event: Event) {
  if (renaming.value) event.preventDefault()
}

function onBackdrop() {
  if (!renaming.value) dialog.value?.close()
}

// ---- 削除

const removing = ref(false)

async function confirmRemove() {
  const { id, url } = props.video
  const used = videoClips.value.some((clip) => clip.source.url === url)
  const message = t({
    en: `Delete the video "${videoName(props.video)}"?\nIt will disappear from the screen.${used ? '\nIt is used in Movie Editor, so its clips will be removed from the timeline too.' : ''}`,
    ja: `動画「${videoName(props.video)}」を削除しますか？\n画面から見えなくなります。${used ? '\nMovie Editor で使っているので、タイムラインのクリップも外れます。' : ''}`,
  })
  if (!window.confirm(message)) return
  removing.value = true
  // 消せたら一覧から無くなるので、このダイアログも閉じる
  if (await remove(id)) checkAgain(url)
  removing.value = false
}
</script>

<template>
  <!-- 枠の外を押しても閉じる -->
  <dialog
    ref="dialog"
    class="video-dialog"
    aria-labelledby="video-dialog-title"
    @close="emit('close')"
    @cancel="onCancel"
    @click.self="onBackdrop"
  >
    <div :class="['video-dialog-body', video.orientation]">
      <video :class="['video-dialog-player', video.orientation]" :src="video.url" controls autoplay playsinline />

      <div class="video-dialog-side">
        <div class="video-dialog-head">
          <h3 id="video-dialog-title">{{ videoName(video) }}</h3>
          <button type="button" class="quiet-button" @click="dialog?.close()">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
        </div>
        <p class="note">{{ meta() }}</p>

        <div class="video-dialog-actions">
          <button type="button" class="quiet-button" :disabled="adding" @click="addToMovie">
            {{ t({ en: 'Add to Movie Editor', ja: 'Movie Editor に追加する' }) }}
          </button>
          <a :href="video.url" download class="quiet-button">{{ t({ en: 'Download', ja: 'ダウンロード' }) }}</a>
          <button ref="renameButton" type="button" class="quiet-button" :disabled="renaming" @click="startRename">
            {{ t({ en: 'Rename', ja: '名前を変える' }) }}
          </button>
          <button type="button" class="quiet-button danger" :disabled="removing" @click="confirmRemove">
            {{ t({ en: 'Delete', ja: '削除' }) }}
          </button>
        </div>

        <div v-if="renaming" class="video-dialog-rename library-caption">
          <input
            ref="titleInput"
            v-model="newTitle"
            class="library-rename"
            type="text"
            :maxlength="MAX_VIDEO_TITLE_LENGTH"
            :placeholder="videoName({ ...video, title: '' })"
            :readonly="savingTitle"
            :aria-label="t({ en: 'Name', ja: '名前' })"
            @keydown="onRenameKey"
          />
          <small>{{ t({ en: 'Enter to save, Esc to cancel', ja: 'Enter で保存、Esc でやめる' }) }}</small>
          <!-- Enter を押しにくいスマートフォンのために、ボタンでも保存・やめるができるようにする -->
          <div class="video-dialog-actions">
            <button type="button" class="quiet-button" :disabled="savingTitle" @click="saveTitle">{{ t({ en: 'Save', ja: '保存' }) }}</button>
            <button type="button" class="quiet-button" :disabled="savingTitle" @click="closeRename">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
          </div>
        </div>

        <p v-if="error" class="error" role="alert">{{ error }}</p>

        <!-- 料金がかかるので、ふだんは畳んでおく -->
        <details v-if="canEditWithAi(video)" class="video-dialog-edit">
          <summary>{{ t({ en: 'Edit with AI (costs money)', ja: 'AIで直す（料金がかかります）' }) }}</summary>
          <VideoEditForm :video-id="video.id" />
        </details>
      </div>
    </div>
  </dialog>
</template>
