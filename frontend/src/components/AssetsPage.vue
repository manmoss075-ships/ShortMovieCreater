<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import AssetGrid from './AssetGrid.vue'

const { t } = useLocale()
</script>

<template>
  <section class="assets-page">
    <h2>{{ t({ en: 'Assets', ja: '素材' }) }}</h2>
    <p class="note">
      {{
        t({
          en: 'Images and videos you uploaded, and videos imported from YouTube (backend/data/assets/). Click a card to use it as a reference for the script and video in AI Video (click again to remove it).',
          ja: 'アップロードした画像・動画と、YouTubeから取り込んだ動画です（backend/data/assets/）。カードを押して選ぶと、「AI動画を作る」で台本と動画の参考に使います（もう一度押すと外れます）。',
        })
      }}
    </p>
    <AssetGrid action="reference" />
  </section>
</template>
