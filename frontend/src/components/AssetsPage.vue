<script setup lang="ts">
import AssetGrid from './AssetGrid.vue'
</script>

<template>
  <section class="assets-page">
    <h2>素材</h2>
    <p class="note">
      アップロードした画像・動画と、YouTubeから取り込んだ動画です（backend/data/assets/）。
      「参考に選ぶ」と、「台本を作る」で台本と動画の参考に使います。
    </p>
    <AssetGrid action="reference" />
  </section>
</template>
