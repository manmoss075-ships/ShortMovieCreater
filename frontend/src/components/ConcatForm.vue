<script setup lang="ts">
import { ref } from 'vue'
import { useConcatForm } from '../composables/useConcatForm.ts'
import { useLocale } from '../composables/useLocale.ts'
import { ACCEPT, ACCEPT_AUDIO, assetName } from '../modules/asset.ts'
import {
  CONCAT_TRANSITION_GROUPS,
  MAX_AUDIO_VOLUME_PERCENT,
  MAX_CONCAT_VIDEOS,
  MAX_IMAGE_SECONDS,
  MIN_IMAGE_SECONDS,
} from '../modules/concat.ts'
import { formatDuration } from '../modules/video.ts'
import AssetGrid from './AssetGrid.vue'
import VideoThumbnail from './VideoThumbnail.vue'

const {
  items,
  title,
  transition,
  loading,
  error,
  candidates,
  problem,
  full,
  audio,
  audioVolume,
  keepOriginalAudio,
  loopAudio,
  uploading,
  uploadCount,
  add,
  addAsset,
  remove,
  move,
  setImageSeconds,
  uploadClips,
  uploadAudio,
  chooseAudio,
  clearAudio,
  submit,
} = useConcatForm()

const { t } = useLocale()

const ORIENTATION_LABELS = {
  vertical: { en: 'Vertical', ja: '縦型' },
  horizontal: { en: 'Horizontal', ja: '横型' },
} as const

// 説明の区切り（日本語は中黒）
const SEPARATOR = { en: ' · ', ja: '・' }

// 並びに足すものを、どこから選ぶか
const source = ref<'videos' | 'assets'>('videos')

// ファイルを選ぶ欄。ブラウザーの標準のボタンはブラウザーの言語で出るので隠し、表示言語に合わせたボタンから開く
const clipInput = ref<HTMLInputElement | null>(null)
const audioInput = ref<HTMLInputElement | null>(null)

function onClipFiles(event: Event) {
  const input = event.target as HTMLInputElement
  void uploadClips([...(input.files ?? [])])
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}

function onAudioFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void uploadAudio(file)
  input.value = ''
}

function onImageSeconds(index: number, event: Event) {
  setImageSeconds(index, Number((event.target as HTMLInputElement).value))
}
</script>

<template>
  <section class="concat-form">
    <h2>Merge</h2>
    <p class="hint">
      {{
        t({
          en: 'Arrange finished videos, or images and videos you upload, to make one video in that order. You can also add music or other audio. The originals are kept. No AI is used, so it\'s free.',
          ja: 'できあがった動画や、アップロードした画像・動画を並べると、その順に1本の動画にします。曲などの音声を重ねることもできます。もとの動画・素材は残ります。AIは使わないので、料金はかかりません。',
        })
      }}
      {{
        t({
          en: 'The size follows the orientation of the first item (1080×1920 for vertical, 1920×1080 for horizontal). Items with a different orientation keep their aspect ratio and the rest is filled with black.',
          ja: '大きさは1つ目の向きに合わせ（縦型なら 1080×1920、横型なら 1920×1080）、向きの違うものは縦横比を保って収め、余りを黒で埋めます。',
        })
      }}
    </p>

    <h3>{{ t({ en: `Order (${items.length})`, ja: `つなげる順番（${items.length}本）` }) }}</h3>
    <p v-if="items.length === 0" class="placeholder">
      {{
        t({
          en: 'Add finished videos, or images and videos from "Add from" below.',
          ja: '下の「追加するもの」から、できあがった動画や画像・動画を追加してください。',
        })
      }}
    </p>
    <ol v-else class="concat-items">
      <li v-for="(item, index) in items" :key="item.key">
        <span class="concat-number">{{ index + 1 }}</span>
        <template v-if="item.type === 'video'">
          <VideoThumbnail :class="['concat-thumb', item.video.orientation]" :src="item.video.url" />
          <span class="concat-text">
            <span class="concat-title">{{ item.title }}</span>
            <span class="concat-meta"
              >{{ t(ORIENTATION_LABELS[item.video.orientation]) }}{{ t(SEPARATOR) }}{{
                formatDuration(item.video.duration_seconds)
              }}</span
            >
          </span>
        </template>
        <template v-else>
          <span v-if="item.asset.kind === 'image'" class="concat-thumb image">
            <img :src="item.asset.url" alt="" />
          </span>
          <VideoThumbnail v-else class="concat-thumb asset" :src="item.asset.url" />
          <span class="concat-text">
            <span class="concat-title">{{ item.title }}</span>
            <label v-if="item.asset.kind === 'image'" class="concat-meta concat-seconds">
              {{ t({ en: 'Image · show for', ja: '画像・表示する長さ' }) }}
              <input
                type="number"
                :min="MIN_IMAGE_SECONDS"
                :max="MAX_IMAGE_SECONDS"
                step="0.5"
                :value="item.imageSeconds"
                @change="onImageSeconds(index, $event)"
              />
              {{ t({ en: 's', ja: '秒' }) }}
            </label>
            <span v-else class="concat-meta">{{ t({ en: 'Uploaded video', ja: 'アップロードした動画' }) }}</span>
          </span>
        </template>
        <span class="concat-actions">
          <button type="button" class="link" :disabled="index === 0" :aria-label="t({ en: 'Move up', ja: '前へ' })" @click="move(index, -1)">↑</button>
          <button
            type="button"
            class="link"
            :disabled="index === items.length - 1"
            :aria-label="t({ en: 'Move down', ja: '後ろへ' })"
            @click="move(index, 1)"
          >
            ↓
          </button>
          <button type="button" class="link danger" @click="remove(index)">{{ t({ en: 'Remove', ja: '外す' }) }}</button>
        </span>
      </li>
    </ol>

    <form class="script-form" @submit.prevent="submit">
      <fieldset class="concat-audio">
        <legend>{{ t({ en: 'Audio (optional)', ja: '重ねる音声（任意）' }) }}</legend>
        <p class="note">
          {{
            t({
              en: 'Add music or narration over the whole video. It is cut to the length of the video and fades out at the end.',
              ja: '曲やナレーションなどを、動画全体に重ねます。動画の長さに合わせて切り、終わりは消えていくようにします。',
            })
          }}
        </p>
        <template v-if="audio">
          <div class="concat-audio-chosen">
            <span class="concat-title">{{ t(assetName(audio)) }}</span>
            <audio :src="audio.url" controls preload="metadata" />
            <button type="button" class="link danger" @click="clearAudio">{{ t({ en: 'Remove', ja: '外す' }) }}</button>
          </div>
          <label>
            {{ t({ en: `Volume (${audioVolume}%)`, ja: `音量（${audioVolume}%）` }) }}
            <input v-model.number="audioVolume" type="range" min="0" :max="MAX_AUDIO_VOLUME_PERCENT" step="5" />
          </label>
          <label class="checkbox">
            <input v-model="keepOriginalAudio" type="checkbox" />
            {{ t({ en: 'Keep the original sound of the videos', ja: 'もとの動画の音も残す' }) }}
          </label>
          <label class="checkbox">
            <input v-model="loopAudio" type="checkbox" />
            {{ t({ en: 'Repeat the audio if it is shorter than the video', ja: '動画より短ければ、音声を繰り返す' }) }}
          </label>
        </template>
        <template v-else>
          <input
            ref="audioInput"
            class="visually-hidden"
            type="file"
            tabindex="-1"
            aria-hidden="true"
            :accept="ACCEPT_AUDIO"
            :disabled="uploading"
            @change="onAudioFile"
          />
          <button type="button" class="plain file-button" :disabled="uploading" @click="audioInput?.click()">
            {{
              uploading
                ? t({ en: 'Uploading…', ja: 'アップロード中…' })
                : t({ en: 'Upload audio (MP3, WAV, M4A, AAC, OGG)', ja: '音声をアップロード（MP3・WAV・M4A・AAC・OGG）' })
            }}
          </button>
          <AssetGrid :key="`audio-${uploadCount}`" class="concat-assets" action="pick" kind="audio" @pick="chooseAudio">
            <template #head>
              <h4>{{ t({ en: 'Or choose saved audio', ja: 'または、保存してある音声から選ぶ' }) }}</h4>
            </template>
          </AssetGrid>
        </template>
      </fieldset>

      <label>
        {{ t({ en: 'Transition', ja: 'つなぎ目の効果' }) }}
        <select v-model="transition">
          <optgroup v-for="group in CONCAT_TRANSITION_GROUPS" :key="group.label.en" :label="t(group.label)">
            <option v-for="option in group.options" :key="option.value" :value="option.value">
              {{ t(option.label) }}
            </option>
          </optgroup>
        </select>
      </label>
      <p v-if="transition !== 'none'" class="note">
        {{
          t({
            en: 'The same effect is used at every join. Clips overlap slightly during the switch, so the total gets 0.3–0.6 seconds shorter per join.',
            ja: 'すべてのつなぎ目に同じ効果を使います。前後の動画を少し重ねて切り替えるので、全体は0.3〜0.6秒ずつ短くなります。',
          })
        }}
      </p>
      <label>
        {{ t({ en: 'Task name (optional)', ja: 'タスクの名前（任意）' }) }}
        <input
          v-model="title"
          type="text"
          maxlength="200"
          :placeholder="t({ en: `Merged video (${items.length})`, ja: `つなげた動画（${items.length}本）` })"
        />
      </label>
      <p v-if="items.length > 0 && problem" class="note">{{ problem }}</p>
      <button type="submit" :disabled="loading || uploading || problem !== ''">{{
        loading ? t({ en: 'Requesting…', ja: '依頼中…' }) : t({ en: 'Make video', ja: '動画を作る' })
      }}</button>
    </form>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <h3>{{ t({ en: 'Add from', ja: '追加するもの' }) }}</h3>
    <div class="concat-sources" role="tablist">
      <button
        type="button"
        role="tab"
        :class="['plain', { selected: source === 'videos' }]"
        :aria-selected="source === 'videos'"
        @click="source = 'videos'"
      >
        {{ t({ en: 'Finished videos', ja: 'できあがった動画' }) }}
      </button>
      <button
        type="button"
        role="tab"
        :class="['plain', { selected: source === 'assets' }]"
        :aria-selected="source === 'assets'"
        @click="source = 'assets'"
      >
        {{ t({ en: 'Images & videos', ja: '画像・動画' }) }}
      </button>
    </div>

    <template v-if="source === 'videos'">
      <p v-if="candidates.length === 0" class="placeholder">
        {{
          t({
            en: 'Nothing yet. Videos you create, or YouTube imports you make vertical, will appear here.',
            ja: 'まだありません。動画を作ったり、YouTube から取り込んだ動画を縦型にしたりすると、ここに並びます。',
          })
        }}
        {{
          t({
            en: '(Restarting the backend clears the task history.)',
            ja: '（バックエンドを再起動すると、それまでのタスクの記録は消えます）',
          })
        }}
      </p>
      <ul v-else class="concat-candidates">
        <li v-for="candidate in candidates" :key="candidate.jobId">
          <VideoThumbnail :class="['concat-thumb', candidate.video.orientation]" :src="candidate.video.url" />
          <span class="concat-text">
            <span class="concat-title">{{ candidate.title }}</span>
            <span class="concat-meta"
              >{{ t(candidate.label) }}{{ t(SEPARATOR) }}{{ t(ORIENTATION_LABELS[candidate.video.orientation]) }}{{ t(SEPARATOR) }}{{
                formatDuration(candidate.video.duration_seconds)
              }}</span
            >
          </span>
          <button type="button" class="link" :disabled="full" @click="add(candidate)">{{ t({ en: 'Add', ja: '追加' }) }}</button>
        </li>
      </ul>
    </template>

    <template v-else>
      <p class="note">
        {{
          t({
            en: 'Upload images or videos, or click a saved one to add it to the order. Images are shown as still frames for the time you set.',
            ja: '画像・動画をアップロードするか、保存してあるものを押すと、順番の最後に追加します。画像は、指定した長さだけ止まった絵として出します。',
          })
        }}
      </p>
      <input
        ref="clipInput"
        class="visually-hidden"
        type="file"
        multiple
        tabindex="-1"
        aria-hidden="true"
        :accept="ACCEPT"
        :disabled="uploading || full"
        @change="onClipFiles"
      />
      <button type="button" class="plain file-button" :disabled="uploading || full" @click="clipInput?.click()">
        {{
          uploading
            ? t({ en: 'Uploading…', ja: 'アップロード中…' })
            : t({ en: 'Upload images or videos', ja: '画像・動画をアップロード' })
        }}
      </button>
      <AssetGrid
        :key="`clips-${uploadCount}`"
        class="concat-assets"
        action="pick"
        :kind="['image', 'video']"
        @pick="addAsset"
      />
    </template>

    <p v-if="full" class="note">
      {{
        t({
          en: `You can merge up to ${MAX_CONCAT_VIDEOS} at a time.`,
          ja: `一度につなげられるのは${MAX_CONCAT_VIDEOS}本までです。`,
        })
      }}
    </p>
  </section>
</template>
