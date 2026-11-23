<script setup lang="ts">
import { useLayoutForm } from '../composables/useLayoutForm.ts'
import { STYLE_TARGETS } from '../modules/layoutStyle.ts'
import TextStyleEditor from './TextStyleEditor.vue'

const props = defineProps<{ assetId: string; initialTitle: string; initialArtist: string }>()

const { title, artist, bottomText, loading, error, detailed, styles, loadingStyles, problem, resetStyles, submit } =
  useLayoutForm(props.assetId, props.initialTitle, props.initialArtist)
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
        <textarea v-model="bottomText" rows="5" maxlength="2000" placeholder="改行はそのまま反映されます" />
        <small>動画の間ずっと表示します。長い行は自動で折り返します。</small>
      </label>

      <label class="check">
        <input v-model="detailed" type="checkbox" />
        <span>
          字幕を細かく設定
          <small>タイトル・アーティスト名・下部の文字ごとに、大きさ・色・背景（帯）・フォントを変えます</small>
        </span>
      </label>

      <div v-if="detailed" class="style-editors">
        <p v-if="loadingStyles || !styles" class="placeholder">今の設定を読み込み中…</p>
        <template v-else>
          <TextStyleEditor
            v-for="target in STYLE_TARGETS"
            :key="target.id"
            v-model="styles[target.id]"
            :label="target.label"
          />
          <button type="button" class="link" @click="resetStyles">layout.toml の設定に戻す</button>
        </template>
      </div>
      <p v-if="problem" class="error" role="alert">{{ problem }}</p>

      <button type="submit" :disabled="loading || (detailed && (!styles || problem !== ''))">
        {{ loading ? '依頼中…' : '縦型動画を作成' }}
      </button>
    </form>

    <p class="note">
      1080×1920 の縦型で、上部にタイトル、中央にこの動画、下部に文字を置きます。AIは使いません。
      「字幕を細かく設定」を切っているときは、backend/layout.toml の見た目で作ります。
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
