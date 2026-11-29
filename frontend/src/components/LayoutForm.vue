<script setup lang="ts">
import { computed } from 'vue'
import { useLayoutForm } from '../composables/useLayoutForm.ts'
import { useLayoutPlayer } from '../composables/useLayoutPlayer.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useOverlayAudioPreview } from '../composables/useOverlayAudioPreview.ts'
import { STYLE_TARGETS, SUBTITLE_POSITIONS } from '../modules/layoutStyle.ts'
import { formatTime } from '../modules/youtube.ts'
import type { Asset } from '../types/api.ts'
import LayoutPreview from './LayoutPreview.vue'
import OverlayAudioEditor from './OverlayAudioEditor.vue'
import SubtitleEditor from './SubtitleEditor.vue'
import TextStyleEditor from './TextStyleEditor.vue'
import VideoThumbnail from './VideoThumbnail.vue'

// 縦型動画の編集画面。左で入力し、右の縦型のプレビューに入力したそばから反映する。
// 上には選んでいる動画を1行で出し、作成のボタンは画面の下に貼り付ける
const props = defineProps<{ asset: Asset; initialTitle: string; initialArtist: string }>()
const emit = defineEmits<{ back: [] }>()

const { t } = useLocale()
const player = useLayoutPlayer()
const {
  title,
  artist,
  bottomText,
  loading,
  error,
  layout,
  styles,
  loadingStyles,
  saved,
  savingStyles,
  stylesMessage,
  subtitles,
  duration,
  overlayAudio,
  bottomTextDisabled,
  problem,
  resetStyles,
  useFileStyles,
  saveStyles,
  clearSavedStyles,
  addSubtitle,
  removeSubtitle,
  useCurrentTime,
  playSubtitle,
  submit,
} = useLayoutForm(props.asset.id, props.initialTitle, props.initialArtist, player)
// プレビューを再生すると、重ねる音声も一緒に鳴らす
useOverlayAudioPreview(player, overlayAudio)

// 選んでいる動画の名前。取り込んだときのタイトルが分からなければ、入力中のタイトル
const videoName = computed(() => props.initialTitle || props.asset.title || title.value || t({ en: 'Imported video', ja: '取り込んだ動画' }))
</script>

<template>
  <section class="layout-editor">
    <header class="layout-target-bar">
      <VideoThumbnail :src="asset.url" />
      <p class="layout-target-name">
        <strong>{{ videoName }}</strong>
        <small v-if="duration !== null">{{ formatTime(duration) }}</small>
      </p>
      <button type="button" class="link" @click="emit('back')">{{ t({ en: 'Choose another', ja: '選び直す' }) }}</button>
    </header>

    <form class="layout-columns script-form" @submit.prevent="submit">
      <div class="layout-fields">
        <label>
          <span>{{ t({ en: 'Title', ja: 'タイトル' }) }} <em class="required">{{ t({ en: 'Required', ja: '必須' }) }}</em></span>
          <input
            v-model="title"
            type="text"
            maxlength="200"
            :placeholder="t({ en: 'Title shown at the top', ja: '上部に出すタイトル' })"
          />
        </label>
        <label>
          {{ t({ en: 'Artist name', ja: 'アーティスト名' }) }}
          <input v-model="artist" type="text" maxlength="200" />
        </label>
        <label>
          {{ t({ en: 'Bottom text', ja: '下部の文字' }) }}
          <textarea
            v-model="bottomText"
            rows="4"
            maxlength="2000"
            :disabled="bottomTextDisabled"
            :placeholder="t({ en: 'Lyrics, song info, etc. Line breaks are kept as is.', ja: '歌詞・楽曲情報など。改行はそのまま反映されます' })"
          />
          <small v-if="bottomTextDisabled">
            {{
              t({
                en: 'Bottom text is unavailable because timed subtitles are set to appear at the bottom (you can change this in "Style details").',
                ja: '時間指定の字幕を下部に出す設定なので、下部の文字は使えません（「見た目の詳細設定」で変えられます）。',
              })
            }}
          </small>
        </label>

        <SubtitleEditor
          v-model="subtitles"
          @add="addSubtitle"
          @remove="removeSubtitle"
          @use-current="useCurrentTime"
          @play="playSubtitle"
        />

        <OverlayAudioEditor :audio="overlayAudio" />

        <details class="style-details">
          <summary>{{ t({ en: 'Style details', ja: '見た目の詳細設定' }) }}</summary>
          <div class="style-editors">
            <p v-if="loadingStyles" class="placeholder">{{ t({ en: 'Loading the current settings…', ja: '今の設定を読み込み中…' }) }}</p>
            <p v-else-if="!styles" class="placeholder">
              {{ t({ en: 'Could not load the current settings.', ja: '今の設定を読み込めませんでした。' }) }}
              <button type="button" class="link" @click="resetStyles">{{ t({ en: 'Reload', ja: '読み込み直す' }) }}</button>
            </p>
            <template v-else>
              <label class="subtitle-position">
                {{ t({ en: 'Where to show timed subtitles', ja: '時間指定の字幕を出す場所' }) }}
                <select v-model="styles.subtitle_position">
                  <option v-for="position in SUBTITLE_POSITIONS" :key="position.id" :value="position.id">
                    {{ t(position.label) }}
                  </option>
                </select>
              </label>
              <label class="shift-y">
                {{ t({ en: 'Vertical position of the bottom text (px)', ja: '下部の文字の上下の位置（px）' }) }}
                <input v-model.number="styles.bottom_shift_y" class="seconds" type="number" step="10" />
                <small>{{
                  t({
                    en: '0 is the middle of the bottom area. Negative moves it up (toward the video), positive moves it down.',
                    ja: '0 で下部の真ん中。マイナスで上（中央の動画の側）、プラスで下に寄ります',
                  })
                }}</small>
              </label>
              <TextStyleEditor
                v-for="target in STYLE_TARGETS"
                :key="target.id"
                v-model="styles[target.id]"
                :label="target.label"
              />
              <div class="style-actions">
                <button type="button" class="plain" :disabled="savingStyles" @click="saveStyles">
                  {{
                    savingStyles
                      ? t({ en: 'Saving…', ja: '保存中…' })
                      : t({ en: 'Save these settings (used by default next time)', ja: 'この設定を保存（次から最初に入る）' })
                  }}
                </button>
                <button type="button" class="link" @click="useFileStyles">{{ t({ en: 'Reset to layout.toml', ja: 'layout.toml の設定に戻す' }) }}</button>
                <button
                  v-if="saved"
                  type="button"
                  class="link danger"
                  :disabled="savingStyles"
                  @click="clearSavedStyles"
                >
                  {{ t({ en: 'Clear saved settings', ja: '保存した設定を消す' }) }}
                </button>
              </div>
              <p v-if="stylesMessage" class="saved-message" role="status">{{ stylesMessage }}</p>
            </template>
          </div>
        </details>

        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </div>

      <!-- スクロールしても右に残す。狭い画面ではフォームの下に回る -->
      <div class="layout-preview-column">
        <LayoutPreview
          v-if="layout && styles"
          :src="asset.url"
          :player="player"
          :layout="layout"
          :styles="styles"
          :title="title"
          :artist="artist"
          :bottom-text="bottomTextDisabled ? '' : bottomText"
          :subtitles="subtitles"
        />
        <p v-else-if="loadingStyles" class="placeholder">{{ t({ en: 'Preparing the preview…', ja: 'プレビューを準備中…' }) }}</p>
        <p v-else class="placeholder">
          {{ t({ en: 'Could not show the preview.', ja: 'プレビューを出せませんでした。' }) }}
          <button type="button" class="link" @click="resetStyles">{{ t({ en: 'Reload', ja: '読み込み直す' }) }}</button>
        </p>
      </div>

      <!-- 画面の下に貼り付け、スクロールの位置にかかわらず押せるようにする -->
      <div class="layout-submit-bar">
        <p v-if="problem" class="layout-submit-hint" role="status">{{ problem }}</p>
        <button type="submit" :disabled="loading || overlayAudio.busy.value || problem !== ''">
          {{ loading ? t({ en: 'Requesting…', ja: '依頼中…' }) : t({ en: 'Create vertical video', ja: '縦型動画を作成' }) }}
        </button>
      </div>
    </form>
  </section>
</template>
