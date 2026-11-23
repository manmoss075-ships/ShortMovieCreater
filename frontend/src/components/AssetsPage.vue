<script setup lang="ts">
import { onMounted } from 'vue'
import { useAssetLibrary } from '../composables/useAssetLibrary.ts'

const { library, loading, error, reload, referenceNumber, select, unselect } = useAssetLibrary()

// タブを開くたびに作り直されるので、そのたびに最新の一覧を取る
onMounted(reload)
</script>

<template>
  <section class="assets-page">
    <div class="page-head">
      <h2>素材</h2>
      <button type="button" class="link" :disabled="loading" @click="reload">
        {{ loading ? '読み込み中…' : '再読み込み' }}
      </button>
    </div>
    <p class="note">
      アップロードした画像・動画と、YouTubeから取り込んだ動画です（backend/data/assets/）。
      「参考に選ぶ」と、作成のページで台本と動画の参考に使います。
    </p>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="!loading && library.length === 0 && !error" class="placeholder">まだ素材がありません。</p>

    <ul class="library">
      <li v-for="asset in library" :key="asset.id">
        <img v-if="asset.kind === 'image'" :src="asset.url" alt="" loading="lazy" />
        <video v-else :src="asset.url" muted playsinline preload="metadata" controls />
        <span class="library-meta">
          {{ asset.kind === 'image' ? '画像' : '動画' }}
          <strong v-if="referenceNumber(asset) > 0">・参考{{ referenceNumber(asset) }}に選択中</strong>
        </span>
        <span class="library-actions">
          <button v-if="referenceNumber(asset) > 0" type="button" class="link" @click="unselect(asset.id)">
            参考から外す
          </button>
          <button v-else type="button" class="link" @click="select(asset)">参考に選ぶ</button>
          <a :href="asset.url" download>ダウンロード</a>
        </span>
      </li>
    </ul>
  </section>
</template>
