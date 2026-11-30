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
          en: 'Images, videos and audio you uploaded, and videos imported from YouTube (backend/data/assets/). Click an image or video card to use it as a reference for the script on the Scenario page (click again to remove it). The same references are passed when making the video in AI Video. Audio is layered on videos in Movie Editor and Shorts.',
          ja: 'アップロードした画像・動画・音声と、YouTubeから取り込んだ動画です（backend/data/assets/）。画像・動画のカードを押して選ぶと、「Scenario」で台本の参考に使います（もう一度押すと外れます）。「AI Video」で動画を作るときも、同じ素材を渡します。音声は「Movie Editor」や「Shorts」で動画に重ねるのに使います。',
        })
      }}
    </p>
    <AssetGrid action="reference" />
  </section>
</template>
