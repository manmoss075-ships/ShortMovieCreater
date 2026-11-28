<script setup lang="ts">
import { ref } from 'vue'
import { useAssets } from '../composables/useAssets.ts'
import { ACCEPT, MAX_ASSETS } from '../modules/asset.ts'
import AssetGrid from './AssetGrid.vue'
import VideoThumbnail from './VideoThumbnail.vue'

const { assets, uploading, error, addFiles, removeAsset } = useAssets()

// 参考を、保存してある素材から選ぶか、新しくアップロードするか
const mode = ref<'upload' | 'existing'>('upload')

function onChange(event: Event) {
  const input = event.target as HTMLInputElement
  void addFiles([...(input.files ?? [])])
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}
</script>

<template>
  <fieldset class="assets">
    <legend>参考素材</legend>
    <p class="assets-description">動画制作の参考にする画像・動画を追加できます（任意）</p>

    <ul v-if="assets.length > 0" class="asset-list">
      <li v-for="(asset, index) in assets" :key="asset.id">
        <img v-if="asset.kind === 'image'" :src="asset.url" :alt="`参考${index + 1}の画像`" />
        <VideoThumbnail v-else :src="asset.url" />
        <span class="asset-label">参考{{ index + 1 }}・{{ asset.kind === 'image' ? '画像' : '動画' }}</span>
        <button type="button" class="link" :aria-label="`参考${index + 1}を外す`" @click="removeAsset(asset.id)">
          外す
        </button>
      </li>
    </ul>

    <div class="asset-sources" role="radiogroup" aria-label="参考素材の追加のしかた">
      <label :class="{ selected: mode === 'upload' }">
        <input v-model="mode" type="radio" value="upload" />
        <span class="asset-source-title">ファイルをアップロード</span>
        <span class="asset-source-note">端末から新しい素材を追加</span>
      </label>
      <label :class="{ selected: mode === 'existing' }">
        <input v-model="mode" type="radio" value="existing" />
        <span class="asset-source-title">ライブラリから選択</span>
        <span class="asset-source-note">保存済みの素材を再利用</span>
      </label>
    </div>

    <template v-if="mode === 'upload'">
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
      </small>
    </template>
    <AssetGrid v-else action="reference" />

    <small>
      台本と動画の両方で、同じ番号の参考として使います。動画を作るときは、参考の動画は先頭3秒だけが使われます。
    </small>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </fieldset>
</template>
