<script setup lang="ts">
import { ref } from 'vue'
import { useYoutubeWorkspace } from '../composables/useYoutubeWorkspace.ts'
import AssetGrid from './AssetGrid.vue'
import LayoutForm from './LayoutForm.vue'
import YoutubeImport from './YoutubeImport.vue'

const { source, target, clearVideo, toggleVideo } = useYoutubeWorkspace()
// 縦型にする動画のプレビュー。時間指定の字幕の「今の位置」に使う
const preview = ref<HTMLVideoElement | null>(null)
</script>

<template>
  <section class="youtube-page">
    <h2>YouTubeから取り込む</h2>
    <p class="note">
      YouTubeの動画の一部を取り込み、AIを使わずに縦型（9:16）の動画に仕上げます。APIキーは要りません。
      新しく取り込んだ動画は「タスク」で、取り込み済みの動画はこの画面で縦型にします。
    </p>

    <div class="script-form">
      <div class="segmented" role="radiogroup" aria-label="縦型にする動画の用意のしかた">
        <label :class="{ selected: source === 'new' }">
          <input v-model="source" type="radio" value="new" />
          新しく取り込む
        </label>
        <label :class="{ selected: source === 'existing' }">
          <input v-model="source" type="radio" value="existing" />
          取り込み済みを使う
        </label>
      </div>

      <!-- 取り込みの入力（プレーヤーと範囲）は、もう一方を見ている間も残しておく -->
      <YoutubeImport v-show="source === 'new'" />
      <AssetGrid
        v-if="source === 'existing'"
        action="pick"
        kind="video"
        :picked-id="target?.asset.id ?? null"
        @pick="toggleVideo($event)"
      />
    </div>

    <article v-if="source === 'existing' && target" class="layout-target video">
      <div class="page-head">
        <h3>縦型にする動画</h3>
        <button type="button" class="link" @click="clearVideo">選び直す</button>
      </div>
      <video ref="preview" class="horizontal" :src="target.asset.url" controls playsinline />
      <!-- 別の動画を選んだら、入力を初期値に戻す -->
      <LayoutForm
        :key="target.asset.id"
        :asset-id="target.asset.id"
        :initial-title="target.title"
        :initial-artist="target.artist"
        :video="preview"
      />
    </article>
  </section>
</template>
