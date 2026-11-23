<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { useLayoutForm } from '../composables/useLayoutForm.ts'
import { STYLE_TARGETS, SUBTITLE_POSITIONS } from '../modules/layoutStyle.ts'
import { formatTime } from '../modules/youtube.ts'
import SubtitleEditor from './SubtitleEditor.vue'
import TextStyleEditor from './TextStyleEditor.vue'

// video は、この動画のプレビュー（親の画面にある <video>）。字幕の時間を合わせるのに使う
const props = defineProps<{
  assetId: string
  initialTitle: string
  initialArtist: string
  video?: HTMLVideoElement | null
}>()

const {
  title,
  artist,
  bottomText,
  loading,
  error,
  detailed,
  styles,
  loadingStyles,
  saved,
  savingStyles,
  stylesMessage,
  subtitles,
  duration,
  subtitlePosition,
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
  previewUrl,
  previewSeconds,
  previewing,
  previewError,
  preview,
  previewSubtitle,
  submit,
} = useLayoutForm(props.assetId, props.initialTitle, props.initialArtist, () => props.video ?? null)

// 字幕を出す場所の表示名
const positionLabel = computed(
  () => SUBTITLE_POSITIONS.find((position) => position.id === subtitlePosition.value)?.label ?? '',
)

// プレビューの動画の長さを、読み込めたら覚える（字幕が長さを超えていないかを確かめるのに使う）
watchEffect((onCleanup) => {
  const video = props.video
  if (!video) return
  const read = () => {
    duration.value = Number.isFinite(video.duration) ? video.duration : null
  }
  read()
  video.addEventListener('loadedmetadata', read)
  onCleanup(() => video.removeEventListener('loadedmetadata', read))
})
</script>

<template>
  <section>
    <h3>縦型動画にする</h3>

    <form class="script-form" @submit.prevent="submit">
      <label>
        タイトル（上部）
        <input v-model="title" type="text" maxlength="200" required />
      </label>
      <label>
        アーティスト名（上部・任意）
        <input v-model="artist" type="text" maxlength="200" />
      </label>
      <label>
        下部の文字（歌詞・字幕・楽曲情報など・任意）
        <textarea
          v-model="bottomText"
          rows="5"
          maxlength="2000"
          :disabled="bottomTextDisabled"
          placeholder="改行はそのまま反映されます"
        />
        <small v-if="bottomTextDisabled">
          時間指定の字幕を下部に出す設定なので、下部の文字は使えません（字幕を出す場所は「字幕を細かく設定」で変えられます）。
        </small>
        <small v-else>動画の間ずっと表示します。長い行は自動で折り返します。</small>
      </label>

      <SubtitleEditor
        v-model="subtitles"
        :has-video="!!video"
        :duration="duration"
        @add="addSubtitle"
        @remove="removeSubtitle"
        @use-current="useCurrentTime"
        @play="playSubtitle"
        @preview="previewSubtitle"
      />

      <label class="check">
        <input v-model="detailed" type="checkbox" />
        <span>
          字幕を細かく設定
          <small>文字ごとの大きさ・色・背景（帯）・フォントと、時間指定の字幕を出す場所を変えます</small>
        </span>
      </label>

      <div v-if="detailed" class="style-editors">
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
            <small>0 で下部の真ん中。マイナスにすると上（中央の動画の側）に、プラスにすると下に寄ります</small>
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
            <button v-if="saved" type="button" class="link danger" :disabled="savingStyles" @click="clearSavedStyles">
              保存した設定を消す
            </button>
          </div>
          <p v-if="stylesMessage" class="saved-message" role="status">{{ stylesMessage }}</p>
        </template>
      </div>
      <p v-if="problem" class="error" role="alert">{{ problem }}</p>

      <section class="layout-preview" aria-label="仕上がりのプレビュー">
        <div class="layout-preview-head">
          <button type="button" class="plain" :disabled="previewing" @click="preview()">
            {{ previewing ? 'プレビューを作成中…' : '仕上がりを見る（動画の今の位置）' }}
          </button>
          <small>動画は作らずに、上の動画で止めている位置のコマで、文字がどこに入るかを1枚の画像で見ます。</small>
        </div>
        <p v-if="previewError" class="error" role="alert">{{ previewError }}</p>
        <figure v-if="previewUrl" class="layout-preview-image">
          <img :src="previewUrl" :alt="`${formatTime(previewSeconds)} の仕上がりのプレビュー`" />
          <figcaption>{{ formatTime(previewSeconds) }}（{{ previewSeconds }}秒）のコマ。入力を変えたら、もう一度押してください。</figcaption>
        </figure>
      </section>

      <button type="submit" :disabled="loading || problem !== '' || (detailed && !styles)">
        {{ loading ? '依頼中…' : '縦型動画を作成' }}
      </button>
    </form>

    <p class="note">
      1080×1920 の縦型で、上部にタイトル、中央にこの動画、下部に文字を置きます。AIは使いません。
      時間指定の字幕は{{ positionLabel }}に出ます。
      「字幕を細かく設定」を切っているときは、{{ saved ? '保存した設定' : 'backend/layout.toml' }}の見た目で作ります。
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
