<script setup lang="ts">
import { onMounted } from 'vue'
import { useAssetUpload } from '../composables/useAssetUpload.ts'
import { useBeatList } from '../composables/useBeatList.ts'
import { useBeatVisit } from '../composables/useBeatVisit.ts'
import { useFileDrop } from '../composables/useFileDrop.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import { formatSavedAt } from '../modules/asset.ts'
import { formatDuration } from '../modules/video.ts'
import AssetGrid from './AssetGrid.vue'

// 保存してある素材と、自分で作ったビート。ここから作品を作る・ビートを直すこともできる
const { creating, startError, startFromAsset } = useProjectStart()
const { beats, loading, error, reload } = useBeatList()
const { openBeat } = useBeatVisit()
const { uploading, uploadError, saveFiles } = useAssetUpload()
const { t } = useLocale()

// ファイルを落としたら、作品は作らずに素材として保存する
useFileDrop(() => true, saveFiles)

onMounted(reload)
</script>

<template>
  <section class="assets-page">
    <h2>{{ t({ en: 'Assets', ja: '素材' }) }}</h2>
    <p class="note">
      {{
        t({
          en: 'Images, videos and audio you uploaded, videos imported from YouTube, and AI voices. You can use them in any project.',
          ja: 'アップロードした画像・動画・音声と、YouTubeから取り込んだ動画、AIの読み上げの声です。どの作品でも使えます。',
        })
      }}
    </p>
    <p v-if="startError" class="error" role="alert">{{ t(startError) }}</p>
    <p v-if="uploading" class="note" role="status">
      {{ t({ en: `Uploading… (${uploading.current} of ${uploading.total})`, ja: `アップロード中…（${uploading.total}個中${uploading.current}個目）` }) }}
    </p>
    <p v-if="uploadError" class="error" role="alert">{{ uploadError }}</p>
    <AssetGrid manage searchable :busy="creating" @pick="startFromAsset" />

    <section class="assets-beats">
      <div class="section-head">
        <h2>{{ t({ en: 'Your beats', ja: '自分で作ったビート' }) }}</h2>
        <button type="button" class="button" @click="openBeat(null)">{{ t({ en: 'Make a beat', ja: 'ビートを作る' }) }}</button>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-else-if="!loading && beats.length === 0" class="placeholder">{{ t({ en: 'No saved beats yet.', ja: '保存したビートはまだありません。' }) }}</p>
      <ul v-if="beats.length > 0" class="beat-list">
        <li v-for="beat in beats" :key="beat.id">
          <span class="beat-list-text">
            <span class="beat-list-name">{{ beat.name }}</span>
            <span class="beat-list-meta">{{ formatDuration(beat.seconds) }}{{ t({ en: ' · ', ja: '・' }) }}{{ formatSavedAt(beat.updated_at) }}</span>
          </span>
          <button type="button" class="button-quiet" @click="openBeat(beat.id)">{{ t({ en: 'Open', ja: '開く' }) }}</button>
        </li>
      </ul>
    </section>
  </section>
</template>
