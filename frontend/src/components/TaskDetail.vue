<script setup lang="ts">
import { computed } from 'vue'
import { useAssets } from '../composables/useAssets.ts'
import { useConcatForm } from '../composables/useConcatForm.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useYoutubeWorkspace } from '../composables/useYoutubeWorkspace.ts'
import { MAX_ASSETS } from '../modules/asset.ts'
import { concatCandidates, transitionLabel } from '../modules/concat.ts'
import { formatElapsed, kindLabel, STATUS_LABELS } from '../modules/job.ts'
import { formatTime } from '../modules/youtube.ts'
import type { Job } from '../types/api.ts'
import VideoEditForm from './VideoEditForm.vue'

const props = defineProps<{ job: Job }>()

const { assets, addAsset } = useAssets()
const { removeError, removeJob } = useJobs()

function confirmRemove() {
  // AIを使うのは動画の作成・修正（kind が video）だけ。YouTube の取り込みと縦型の組み立てに料金はかからない
  const running =
    props.job.kind === 'video'
      ? 'このタスクを取り消して削除しますか？\n動画を作るAIへの依頼は途中で止められないため、料金はかかります（できた動画はファイルとして残ります）。'
      : 'このタスクを取り消して削除しますか？\n途中の処理（ダウンロード・変換・組み立て）を止めます。AIは使っていないので、料金はかかりません。'
  const message =
    props.job.status === 'running'
      ? running
      : 'このタスクを削除しますか？\n一覧から見えなくなります。できた動画や素材のファイルは残ります。'
  if (window.confirm(message)) void removeJob(props.job.id)
}

// 取り込みのタスクで保存した素材。ほかの種類のタスクや、終わっていなければ null
const importedAsset = computed(() => (props.job.kind === 'youtube_import' ? props.job.asset : null))
const selected = computed(() => assets.value.some((asset) => asset.id === importedAsset.value?.id))

function addToReferences() {
  if (importedAsset.value) addAsset(importedAsset.value)
}

// 取り込んだ動画を縦型にする。「動画を作成」の編集画面（左で入力、右に縦型のプレビュー）に移る
const { useVideo } = useYoutubeWorkspace()
const { goCreate } = useNavigation()

function openLayout() {
  if (!importedAsset.value) return
  useVideo(importedAsset.value)
  goCreate('youtube')
}

// できあがった動画なら、「動画をつなげる」の並びに足せる
const { addAndOpen, full: concatFull } = useConcatForm()
const concatCandidate = computed(() => concatCandidates([props.job])[0] ?? null)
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
          終わると、縦型動画にしたり、「AI動画を作る」の参考に選んだりできます。
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.asset" class="video">
        <video class="horizontal" :src="job.asset.url" controls playsinline />
        <p class="total">素材として保存しました（backend/data/assets/）。<a :href="job.asset.url" download>ダウンロード</a></p>
        <p v-if="selected" class="note">「AI動画を作る」で、参考に選んであります。</p>
        <template v-else>
          <!-- 外したあとや、上限で追加できなかったときに、もう一度選べるようにする -->
          <button
            type="button"
            class="link"
            :disabled="assets.length >= MAX_ASSETS"
            @click="addToReferences"
          >
            「AI動画を作る」の参考に追加する
          </button>
          <p v-if="assets.length >= MAX_ASSETS" class="note">
            参考の素材が{{ MAX_ASSETS }}点あります。どれかを外すと追加できます。
          </p>
        </template>
        <div class="script-form">
          <button type="button" @click="openLayout">縦型動画を作る</button>
        </div>
      </article>
    </template>

    <!-- 縦型レイアウトの組み立て -->
    <template v-else-if="job.kind === 'layout'">
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" aria-label="縦型の動画を組み立て中" />
        <p class="note">
          タイトルと文字を重ねて、縦型の動画に組み立てています。動画の長さによって数十秒〜数分かかります。
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.video" class="video">
        <video class="vertical" :src="job.video.url" controls playsinline />
        <p class="total">
          {{ job.video.aspect_ratio }}・{{ job.video.width }}×{{ job.video.height }}・{{ job.video.duration_seconds }}秒
          <a :href="job.video.url" download>ダウンロード</a>
        </p>
      </article>
    </template>

    <!-- 動画のつなぎ合わせ -->
    <template v-else-if="job.kind === 'concat'">
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" aria-label="動画をつなげ中" />
        <p class="note">
          {{ job.source_video_ids.length }}本の動画を1本につなげています。動画の長さによって数十秒〜数分かかります。
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.video" class="video">
        <video :class="job.video.orientation" :src="job.video.url" controls playsinline />
        <p class="total">
          {{ job.source_video_ids.length }}本をつなげました（{{ transitionLabel(job.transition) }}）・{{ job.video.aspect_ratio }}・{{ job.video.width }}×{{
            job.video.height
          }}・{{ job.video.duration_seconds }}秒
          <a :href="job.video.url" download>ダウンロード</a>
        </p>
      </article>
    </template>

    <!-- 動画の作成・修正 -->
    <template v-else>
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" aria-label="動画を作成中" />
        <p class="note">
          AIが動画を{{ job.source_video_id === null ? '作って' : '修正して' }}います。数十秒〜数分かかります。
          この画面を離れても作成は続き、タスクのページからいつでも戻れます。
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

    <p v-if="concatCandidate" class="concat-add">
      <button type="button" class="link" :disabled="concatFull" @click="addAndOpen(concatCandidate)">
        この動画を「動画をつなげる」に追加する
      </button>
    </p>

    <div class="task-foot">
      <p class="task-id">ジョブID: {{ job.id }}</p>
      <button type="button" class="link danger" @click="confirmRemove">
        {{ job.status === 'running' ? '取り消して削除' : 'このタスクを削除' }}
      </button>
    </div>
    <p v-if="removeError" class="error" role="alert">{{ removeError }}</p>
  </section>
</template>
