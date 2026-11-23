<script setup lang="ts">
import { useLayoutForm } from '../composables/useLayoutForm.ts'

const props = defineProps<{ assetId: string; initialTitle: string; initialArtist: string }>()

const { title, artist, bottomText, loading, error, submit } = useLayoutForm(
  props.assetId,
  props.initialTitle,
  props.initialArtist,
)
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

      <button type="submit" :disabled="loading">{{ loading ? '依頼中…' : '縦型動画を作成' }}</button>
    </form>

    <p class="note">
      1080×1920 の縦型で、上部にタイトル、中央にこの動画、下部に文字を置きます。AIは使いません。
      高さ・色・文字の大きさは backend/layout.toml で変えられます。
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
