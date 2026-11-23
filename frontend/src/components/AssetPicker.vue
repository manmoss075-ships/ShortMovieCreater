<script setup lang="ts">
import { useAssets } from '../composables/useAssets.ts'
import { ACCEPT, MAX_ASSETS } from '../modules/asset.ts'
import YoutubeImport from './YoutubeImport.vue'

const { assets, uploading, error, addFiles, removeAsset } = useAssets()

function onChange(event: Event) {
  const input = event.target as HTMLInputElement
  void addFiles([...(input.files ?? [])])
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}
</script>

<template>
  <fieldset class="assets">
    <legend>参考にする画像・動画（任意）</legend>

    <ul v-if="assets.length > 0" class="asset-list">
      <li v-for="(asset, index) in assets" :key="asset.id">
        <img v-if="asset.kind === 'image'" :src="asset.url" :alt="`参考${index + 1}の画像`" />
        <video v-else :src="asset.url" muted playsinline preload="metadata" />
        <span class="asset-label">参考{{ index + 1 }}・{{ asset.kind === 'image' ? '画像' : '動画' }}</span>
        <button type="button" class="link" :aria-label="`参考${index + 1}を外す`" @click="removeAsset(asset.id)">
          外す
        </button>
      </li>
    </ul>

    <input
      type="file"
      multiple
      :accept="ACCEPT"
      :disabled="uploading || assets.length >= MAX_ASSETS"
      aria-label="参考にする画像・動画を選ぶ"
      @change="onChange"
    />
    <small>
      {{ uploading ? 'アップロード中…' : `画像（JPEG・PNG）と動画（MP4・MOV・WebM）を${MAX_ASSETS}点まで。` }}
      台本と動画の両方で、同じ番号の参考として使います。動画を作るときは、参考の動画は先頭3秒だけが使われます。
    </small>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <YoutubeImport />
  </fieldset>
</template>
