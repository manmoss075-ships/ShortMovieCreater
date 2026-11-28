<script setup lang="ts">
import { computed } from 'vue'
import { useLayoutForm } from '../composables/useLayoutForm.ts'
import { useLayoutPlayer } from '../composables/useLayoutPlayer.ts'
import { STYLE_TARGETS, SUBTITLE_POSITIONS } from '../modules/layoutStyle.ts'
import { formatTime } from '../modules/youtube.ts'
import type { Asset } from '../types/api.ts'
import LayoutPreview from './LayoutPreview.vue'
import SubtitleEditor from './SubtitleEditor.vue'
import TextStyleEditor from './TextStyleEditor.vue'
import VideoThumbnail from './VideoThumbnail.vue'

// 縦型動画の編集画面。左で入力し、右の縦型のプレビューに入力したそばから反映する。
// 上には選んでいる動画を1行で出し、作成のボタンは画面の下に貼り付ける
const props = defineProps<{ asset: Asset; initialTitle: string; initialArtist: string }>()
const emit = defineEmits<{ back: [] }>()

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

// 選んでいる動画の名前。取り込んだときのタイトルが分からなければ、入力中のタイトル
const videoName = computed(() => props.initialTitle || props.asset.title || title.value || '取り込んだ動画')
</script>

<template>
  <section class="layout-editor">
    <header class="layout-target-bar">
      <VideoThumbnail :src="asset.url" />
      <p class="layout-target-name">
        <strong>{{ videoName }}</strong>
        <small v-if="duration !== null">{{ formatTime(duration) }}</small>
      </p>
      <button type="button" class="link" @click="emit('back')">選び直す</button>
    </header>

    <form class="layout-columns script-form" @submit.prevent="submit">
      <div class="layout-fields">
        <label>
          <span>タイトル <em class="required">必須</em></span>
          <input v-model="title" type="text" maxlength="200" placeholder="上部に出すタイトル" />
        </label>
        <label>
          アーティスト名
          <input v-model="artist" type="text" maxlength="200" />
        </label>
        <label>
          下部の文字
          <textarea
            v-model="bottomText"
            rows="4"
            maxlength="2000"
            :disabled="bottomTextDisabled"
            placeholder="歌詞・楽曲情報など。改行はそのまま反映されます"
          />
          <small v-if="bottomTextDisabled">
            時間指定の字幕を下部に出す設定なので、下部の文字は使えません（「見た目の詳細設定」で変えられます）。
          </small>
        </label>

        <SubtitleEditor
          v-model="subtitles"
          @add="addSubtitle"
          @remove="removeSubtitle"
          @use-current="useCurrentTime"
          @play="playSubtitle"
        />

        <details class="style-details">
          <summary>見た目の詳細設定</summary>
          <div class="style-editors">
            <p v-if="loadingStyles" class="placeholder">今の設定を読み込み中…</p>
            <p v-else-if="!styles" class="placeholder">
              今の設定を読み込めませんでした。
              <button type="button" class="link" @click="resetStyles">読み込み直す</button>
            </p>
            <template v-else>
              <label class="subtitle-position">
                時間指定の字幕を出す場所
                <select v-model="styles.subtitle_position">
                  <option v-for="position in SUBTITLE_POSITIONS" :key="position.id" :value="position.id">
                    {{ position.label }}
                  </option>
                </select>
              </label>
              <label class="shift-y">
                下部の文字の上下の位置（px）
                <input v-model.number="styles.bottom_shift_y" class="seconds" type="number" step="10" />
                <small>0 で下部の真ん中。マイナスで上（中央の動画の側）、プラスで下に寄ります</small>
              </label>
              <TextStyleEditor
                v-for="target in STYLE_TARGETS"
                :key="target.id"
                v-model="styles[target.id]"
                :label="target.label"
              />
              <div class="style-actions">
                <button type="button" class="plain" :disabled="savingStyles" @click="saveStyles">
                  {{ savingStyles ? '保存中…' : 'この設定を保存（次から最初に入る）' }}
                </button>
                <button type="button" class="link" @click="useFileStyles">layout.toml の設定に戻す</button>
                <button
                  v-if="saved"
                  type="button"
                  class="link danger"
                  :disabled="savingStyles"
                  @click="clearSavedStyles"
                >
                  保存した設定を消す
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
        <p v-else-if="loadingStyles" class="placeholder">プレビューを準備中…</p>
        <p v-else class="placeholder">
          プレビューを出せませんでした。
          <button type="button" class="link" @click="resetStyles">読み込み直す</button>
        </p>
      </div>

      <!-- 画面の下に貼り付け、スクロールの位置にかかわらず押せるようにする -->
      <div class="layout-submit-bar">
        <p v-if="problem" class="layout-submit-hint" role="status">{{ problem }}</p>
        <button type="submit" :disabled="loading || problem !== ''">
          {{ loading ? '依頼中…' : '縦型動画を作成' }}
        </button>
      </div>
    </form>
  </section>
</template>
