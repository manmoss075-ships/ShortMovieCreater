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
          en: 'Images and videos you uploaded, and videos imported from YouTube (backend/data/assets/). Click a card to use it as a reference for the script on the Script page (click again to remove it). The same references are passed when making the video in AI Video.',
          ja: 'アップロードした画像・動画と、YouTubeから取り込んだ動画です（backend/data/assets/）。カードを押して選ぶと、「Script」で台本の参考に使います（もう一度押すと外れます）。「AI Video」で動画を作るときも、同じ素材を渡します。',
        })
      }}
    </p>
    <AssetGrid action="reference" />
  </section>
</template>
