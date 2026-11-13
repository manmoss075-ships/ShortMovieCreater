<script setup lang="ts">
import { formatElapsed, kindLabel, STATUS_LABELS } from '../modules/job.ts'
import type { VideoJob } from '../types/api.ts'
import VideoEditForm from './VideoEditForm.vue'

defineProps<{ job: VideoJob }>()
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

    <p class="task-id">ジョブID: {{ job.id }}</p>
  </section>
</template>
