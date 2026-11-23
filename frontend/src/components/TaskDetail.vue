<script setup lang="ts">
import { computed } from 'vue'
import { useAssets } from '../composables/useAssets.ts'
import { MAX_ASSETS } from '../modules/asset.ts'
import { formatElapsed, kindLabel, STATUS_LABELS } from '../modules/job.ts'
import { formatTime } from '../modules/youtube.ts'
import type { Job } from '../types/api.ts'
import VideoEditForm from './VideoEditForm.vue'

const props = defineProps<{ job: Job }>()

const { assets, addAsset } = useAssets()

// 取り込みのタスクで保存した素材。ほかの種類のタスクや、終わっていなければ null
const importedAsset = computed(() => (props.job.kind === 'youtube_import' ? props.job.asset : null))
const selected = computed(() => assets.value.some((asset) => asset.id === importedAsset.value?.id))

function addToReferences() {
  if (importedAsset.value) addAsset(importedAsset.value)
}
</script>

<template>
  <section class="task-detail">
    <h2>{{ job.title }}</h2>
    <p class="task-state">
      <span :class="['dot', job.status]" aria-hidden="true" />
      <strong>{{ kindLabel(job) }}・{{ STATUS_LABELS[job.status] }}</strong>
      <span v-if="job.status === 'running'">{{ formatElapsed(job.elapsed_seconds) }}経過</span>
      <span v-else>かかった時間 {{ formatElapsed(job.elapsed_seconds) }}</span>
    </p>

    <!-- YouTube からの取り込み -->
    <template v-if="job.kind === 'youtube_import'">
      <p class="import-source">
        <a :href="job.url" target="_blank" rel="noopener noreferrer">{{ job.url }}</a>
        の {{ formatTime(job.start_seconds) }}〜{{ formatTime(job.end_seconds) }}
      </p>

      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" aria-label="YouTubeから取り込み中" />
        <p class="note">
          YouTubeからダウンロードして、mp4に変換しています。高画質の動画だと数分かかります。
          終わると作成の画面の参考に追加されます。
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.asset" class="video">
        <video class="horizontal" :src="job.asset.url" controls playsinline />
        <p class="total">参考の素材として保存しました。<a :href="job.asset.url" download>ダウンロード</a></p>
        <p v-if="selected" class="note">作成の画面で、参考に選んであります。</p>
        <template v-else>
          <!-- 外したあとや、上限で追加できなかったときに、もう一度選べるようにする -->
          <button
            type="button"
            class="link"
            :disabled="assets.length >= MAX_ASSETS"
            @click="addToReferences"
          >
            参考に追加する
          </button>
          <p v-if="assets.length >= MAX_ASSETS" class="note">
            参考の素材が{{ MAX_ASSETS }}点あります。どれかを外すと追加できます。
          </p>
        </template>
      </article>
    </template>

    <!-- 動画の作成・修正 -->
    <template v-else>
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" aria-label="動画を作成中" />
        <p class="note">
          AIが動画を{{ job.source_video_id === null ? '作って' : '修正して' }}います。数十秒〜数分かかります。
          この画面を離れても作成は続き、左のタスク欄からいつでも戻れます。
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.video" class="video">
        <video :class="job.video.orientation" :src="job.video.url" controls playsinline />
        <p class="total">
          {{ job.video.aspect_ratio }}・{{ job.video.width }}×{{ job.video.height }}・{{ job.video.duration_seconds }}秒
          <a :href="job.video.url" download>ダウンロード</a>
        </p>
        <!-- 別のタスクを開いたら、書きかけの指示を持ち越さない -->
        <VideoEditForm :key="job.video.id" :video-id="job.video.id" />
      </article>
    </template>

    <p class="task-id">ジョブID: {{ job.id }}</p>
  </section>
</template>
