<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import type { OverlayAudio } from '../composables/useOverlayAudio.ts'
import { ACCEPT_AUDIO, assetName } from '../modules/asset.ts'
import { MAX_AUDIO_VOLUME_PERCENT } from '../modules/overlayAudio.ts'
import AssetGrid from './AssetGrid.vue'

// 作る動画に重ねる音声を選び、重ね方を決める欄。動画をつなげる画面と、縦型にする画面で使う。
// 音声は、Beat Editor で作ったビート・アップロードしたファイル・保存してある音声から選ぶ
const props = defineProps<{ audio: OverlayAudio }>()

const { asset, settings, busy, error, savedCount, beats, clear, choose, upload, loadBeats, chooseBeat } = props.audio
const { t } = useLocale()

// 音声をどこから選ぶか
const source = ref<'beat' | 'upload' | 'saved'>('beat')
const SOURCES = [
  { id: 'beat', label: { en: 'Beat', ja: 'ビート' } },
  { id: 'upload', label: { en: 'Upload', ja: 'アップロード' } },
  { id: 'saved', label: { en: 'Saved audio', ja: '保存してある音声' } },
] as const

// ファイルを選ぶ欄。ブラウザーの標準のボタンはブラウザーの言語で出るので隠し、表示言語に合わせたボタンから開く
const fileInput = ref<HTMLInputElement | null>(null)

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void upload(file)
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}

onMounted(loadBeats)
</script>

<template>
  <fieldset class="overlay-audio">
    <legend>{{ t({ en: 'Audio (optional)', ja: '重ねる音声（任意）' }) }}</legend>
    <p class="note">
      {{
        t({
          en: 'Add a beat, music or narration over the whole video. It is cut to the length of the video and fades out at the end.',
          ja: 'ビートや曲、ナレーションなどを動画全体に重ねます。動画の長さに合わせて切り、終わりは消えていくようにします。',
        })
      }}
    </p>

    <template v-if="asset">
      <div class="overlay-audio-chosen">
        <span class="overlay-audio-name">{{ t(assetName(asset)) }}</span>
        <audio :src="asset.url" controls preload="metadata" />
        <button type="button" class="link danger" @click="clear">{{ t({ en: 'Remove', ja: '外す' }) }}</button>
      </div>
      <label>
        {{ t({ en: `Volume (${settings.volume}%)`, ja: `音量（${settings.volume}%）` }) }}
        <input v-model.number="settings.volume" type="range" min="0" :max="MAX_AUDIO_VOLUME_PERCENT" step="5" />
      </label>
      <label class="overlay-audio-start">
        {{ t({ en: 'Start from (seconds into the audio)', ja: '音声の何秒目から使うか' }) }}
        <input v-model.number="settings.startSeconds" class="seconds" type="number" min="0" step="0.5" />
      </label>
      <label class="checkbox">
        <input v-model="settings.keepOriginal" type="checkbox" />
        {{ t({ en: 'Keep the original sound of the video', ja: 'もとの動画の音も残す' }) }}
      </label>
      <label class="checkbox">
        <input v-model="settings.loop" type="checkbox" />
        {{ t({ en: 'Repeat the audio if it is shorter than the video', ja: '動画より短ければ、音声を繰り返す' }) }}
      </label>
    </template>

    <template v-else>
      <div class="overlay-audio-sources" role="tablist">
        <button
          v-for="item in SOURCES"
          :key="item.id"
          type="button"
          role="tab"
          :class="['plain', { selected: source === item.id }]"
          :aria-selected="source === item.id"
          @click="source = item.id"
        >
          {{ t(item.label) }}
        </button>
      </div>

      <template v-if="source === 'beat'">
        <p v-if="beats.length === 0" class="placeholder">
          {{ t({ en: 'No saved beats yet.', ja: 'まだ保存したビートがありません。' }) }}
          <a href="#/beats">{{ t({ en: 'Make one in Beat Editor →', ja: 'Beat Editor で作る →' }) }}</a>
        </p>
        <template v-else>
          <p class="note">
            {{
              t({
                en: 'The beat is turned into audio as long as the video and saved as an audio asset.',
                ja: 'ビートを動画の長さの音声にして、音声の素材として保存してから使います。',
              })
            }}
          </p>
          <ul class="overlay-audio-beats">
            <li v-for="beat in beats" :key="beat.id">
              <span class="overlay-audio-name">{{ beat.name }}</span>
              <small>{{ beat.bpm }} BPM</small>
              <button type="button" class="link" :disabled="busy" @click="chooseBeat(beat.id)">
                {{ t({ en: 'Use', ja: '使う' }) }}
              </button>
            </li>
          </ul>
        </template>
      </template>

      <template v-else-if="source === 'upload'">
        <input
          ref="fileInput"
          class="visually-hidden"
          type="file"
          tabindex="-1"
          aria-hidden="true"
          :accept="ACCEPT_AUDIO"
          :disabled="busy"
          @change="onFile"
        />
        <button type="button" class="plain file-button" :disabled="busy" @click="fileInput?.click()">
          {{ t({ en: 'Upload audio (MP3, WAV, M4A, AAC, OGG)', ja: '音声をアップロード（MP3・WAV・M4A・AAC・OGG）' }) }}
        </button>
      </template>

      <AssetGrid v-else :key="savedCount" action="pick" kind="audio" @pick="choose" />

      <p v-if="busy" class="placeholder" role="status">{{ t({ en: 'Preparing the audio…', ja: '音声を準備中…' }) }}</p>
    </template>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </fieldset>
</template>
