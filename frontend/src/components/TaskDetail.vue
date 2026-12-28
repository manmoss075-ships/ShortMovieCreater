<script setup lang="ts">
import { computed } from 'vue'
import { useAssets } from '../composables/useAssets.ts'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import { useYoutubeWorkspace } from '../composables/useYoutubeWorkspace.ts'
import { MAX_ASSETS } from '../modules/asset.ts'
import { formatCreatedAt, formatElapsed, kindLabel, STATUS_LABELS } from '../modules/job.ts'
import { movieCandidateOf } from '../modules/movie.ts'
import { formatTime } from '../modules/youtube.ts'
import type { Job } from '../types/api.ts'
import VideoEditForm from './VideoEditForm.vue'

const props = defineProps<{ job: Job }>()

const { assets, addAsset } = useAssets()
const { removeError, removeJob } = useJobs()
const { t, locale, intl } = useLocale()

function confirmRemove() {
  // AIを使うのは動画の作成・修正（kind が video）とナレーション。YouTube の取り込みと縦型の組み立てに料金はかからない
  const running =
    props.job.kind === 'narration'
      ? t({
          en: 'Cancel and delete this task?\nLines already sent to the voice AI are charged. The remaining lines are not made.',
          ja: 'このタスクを取り消して削除しますか？\n声を作るAIにすでに頼んだ行の分は、料金がかかります。残りの行は作りません。',
        })
      : props.job.kind === 'video'
      ? t({
          en: 'Cancel and delete this task?\nThe request to the video AI cannot be stopped midway, so you will still be charged (the finished video is kept as a file).',
          ja: 'このタスクを取り消して削除しますか？\n動画を作るAIへの依頼は途中で止められないため、料金はかかります（できた動画はファイルとして残ります）。',
        })
      : t({
          en: 'Cancel and delete this task?\nThis stops the processing (download, conversion, assembly). No AI is used, so there is no charge.',
          ja: 'このタスクを取り消して削除しますか？\n途中の処理（ダウンロード・変換・組み立て）を止めます。AIは使っていないので、料金はかかりません。',
        })
  const message =
    props.job.status === 'running'
      ? running
      : t({
          en: 'Delete this task?\nIt will be removed from the list. Finished videos and asset files are kept.',
          ja: 'このタスクを削除しますか？\n一覧から見えなくなります。できた動画や素材のファイルは残ります。',
        })
  if (window.confirm(message)) void removeJob(props.job.id)
}

// 取り込みのタスクで保存した素材。ほかの種類のタスクや、終わっていなければ null
const importedAsset = computed(() => (props.job.kind === 'youtube_import' ? props.job.asset : null))
const selected = computed(() => assets.value.some((asset) => asset.id === importedAsset.value?.id))

function addToReferences() {
  if (importedAsset.value) addAsset(importedAsset.value)
}

// 取り込んだ動画を縦型にする。「Shorts」の編集画面（左で入力、右に縦型のプレビュー）に移る
const { useVideo } = useYoutubeWorkspace()
const { go } = useNavigation()

function openLayout() {
  if (!importedAsset.value) return
  useVideo(importedAsset.value)
  go('vertical')
}

// できあがった動画なら、Movie の映像のトラックの最後に足して、Movie の画面を開ける。
// タスクの記録は作り終えた時点の写しなので、名前は作った動画の一覧のものを使い、削除した動画（一覧に無い）は足せないようにする。
// 一覧を読めていない間は、タスクの記録のものを使う
const { addCandidate, addAsset: addAssetToMovie } = useMovieEditor()
const { videos, loaded: videosLoaded } = useVideoLibrary()
const movieCandidate = computed(() => {
  const made = 'video' in props.job ? props.job.video : null
  if (!made) return null
  const video = videosLoaded.value ? videos.value.find((item) => item.id === made.id) : made
  return video ? movieCandidateOf(video) : null
})

async function addToMovie() {
  if (!movieCandidate.value) return
  await addCandidate(movieCandidate.value)
  go('movie')
}

// できあがったナレーションを、Movie の音声のトラックの再生位置に置いて、Movie の画面を開く
const narrationAsset = computed(() => (props.job.kind === 'narration' && props.job.status === 'done' ? props.job.asset : null))

async function addNarrationToMovie() {
  if (!narrationAsset.value) return
  await addAssetToMovie(narrationAsset.value)
  go('movie')
}
</script>

<template>
  <section class="task-detail">
    <h2>{{ job.title }}</h2>
    <p class="task-state">
      <span :class="['dot', job.status]" aria-hidden="true" />
      <strong>{{ t(kindLabel(job)) }}{{ t({ en: ' · ', ja: '・' }) }}{{ t(STATUS_LABELS[job.status]) }}</strong>
      <span v-if="job.status === 'running'">
        {{
          t({
            en: `${formatElapsed(job.elapsed_seconds).en} elapsed`,
            ja: `${formatElapsed(job.elapsed_seconds).ja}経過`,
          })
        }}
      </span>
      <span v-else>
        {{
          t({
            en: `Created ${formatCreatedAt(job.created_at, intl)}`,
            ja: `作成日時 ${formatCreatedAt(job.created_at, intl)}`,
          })
        }}
      </span>
    </p>

    <!-- YouTube からの取り込み -->
    <template v-if="job.kind === 'youtube_import'">
      <p class="import-source">
        <template v-if="locale === 'ja'">
          <a :href="job.url" target="_blank" rel="noopener noreferrer">{{ job.url }}</a>
          の {{ formatTime(job.start_seconds) }}〜{{ formatTime(job.end_seconds) }}
        </template>
        <template v-else>
          {{ formatTime(job.start_seconds) }}–{{ formatTime(job.end_seconds) }} of
          <a :href="job.url" target="_blank" rel="noopener noreferrer">{{ job.url }}</a>
        </template>
      </p>

      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" :aria-label="t({ en: 'Importing from YouTube', ja: 'YouTubeから取り込み中' })" />
        <p class="note">
          {{
            t({
              en: 'Downloading from YouTube and converting to mp4. High-quality videos can take a few minutes. When done, you can make it vertical or choose it as a reference for a script.',
              ja: 'YouTubeからダウンロードして、mp4に変換しています。高画質の動画だと数分かかります。終わると、縦型動画にしたり、「Scenario」で台本の参考に選んだりできます。',
            })
          }}
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.asset" class="video">
        <video class="horizontal" :src="job.asset.url" controls playsinline />
        <p class="total">
          {{ t({ en: 'Saved as an asset. ', ja: '素材として保存しました。' })
          }}<a :href="job.asset.url" download>{{ t({ en: 'Download', ja: 'ダウンロード' }) }}</a>
        </p>
        <p v-if="selected" class="note">
          {{ t({ en: 'Selected as a reference for the script.', ja: '「Scenario」で、台本の参考に選んであります。' }) }}
        </p>
        <template v-else>
          <!-- 外したあとや、上限で追加できなかったときに、もう一度選べるようにする -->
          <button
            type="button"
            class="link"
            :disabled="assets.length >= MAX_ASSETS"
            @click="addToReferences"
          >
            {{ t({ en: 'Add as a reference for the script', ja: '「Scenario」の台本の参考に追加する' }) }}
          </button>
          <p v-if="assets.length >= MAX_ASSETS" class="note">
            {{
              t({
                en: `There are already ${MAX_ASSETS} reference assets. Remove one to add this.`,
                ja: `参考の素材が${MAX_ASSETS}点あります。どれかを外すと追加できます。`,
              })
            }}
          </p>
        </template>
        <div class="script-form">
          <button type="button" @click="openLayout">{{ t({ en: 'Make a vertical video', ja: '縦型動画を作る' }) }}</button>
        </div>
      </article>
    </template>

    <!-- 縦型レイアウトの組み立て -->
    <template v-else-if="job.kind === 'layout'">
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" :aria-label="t({ en: 'Assembling the vertical video', ja: '縦型の動画を組み立て中' })" />
        <p class="note">
          {{
            t({
              en: 'Adding the title and text and assembling the vertical video. This takes from tens of seconds to a few minutes, depending on the length.',
              ja: 'タイトルと文字を重ねて、縦型の動画に組み立てています。動画の長さによって数十秒〜数分かかります。',
            })
          }}
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.video" class="video">
        <video class="vertical" :src="job.video.url" controls playsinline />
        <p class="total">
          {{
            t({
              en: `${job.video.aspect_ratio} · ${job.video.width}×${job.video.height} · ${job.video.duration_seconds}s${job.audio_asset_id ? ' · with audio' : ''}`,
              ja: `${job.video.aspect_ratio}・${job.video.width}×${job.video.height}・${job.video.duration_seconds}秒${job.audio_asset_id ? '・音声あり' : ''}`,
            })
          }}
          <a :href="job.video.url" download>{{ t({ en: 'Download', ja: 'ダウンロード' }) }}</a>
        </p>
      </article>
    </template>

    <!-- ナレーションの音声 -->
    <template v-else-if="job.kind === 'narration'">
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" :aria-label="t({ en: 'Making the narration', ja: 'ナレーションを作成中' })" />
        <p class="note">
          {{
            t({
              en: `The AI is reading ${job.line_count} ${job.line_count === 1 ? 'line' : 'lines'} aloud, one at a time. This takes from a few seconds to a minute or so per line.`,
              ja: `AIが${job.line_count}行を1行ずつ読み上げています。1行あたり数秒〜1分ほどかかります。`,
            })
          }}
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.asset" class="video">
        <audio :src="job.asset.url" controls preload="metadata" />
        <p class="total">
          {{ t({ en: 'Saved as an audio asset. ', ja: '音声の素材として保存しました。' })
          }}<a :href="job.asset.url" download>{{ t({ en: 'Download', ja: 'ダウンロード' }) }}</a>
        </p>
        <p class="note">
          {{
            t({
              en: 'Choose it under "Narration audio" on the AI Video page to lay it over the video. The button below places it at the playhead on the Movie Editor audio track. It can also be used in Shorts.',
              ja: 'AI Video の画面の「ナレーションの音声」で選ぶと、できた動画に重ねられます。下のボタンで、Movie Editor の音声のトラックの再生位置に置けます。Shorts でも使えます。',
            })
          }}
        </p>
      </article>
    </template>

    <!-- Movie（タイムラインから作る動画） -->
    <template v-else-if="job.kind === 'movie'">
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" :aria-label="t({ en: 'Making the movie', ja: '動画を作成中' })" />
        <p class="note">
          {{
            t({
              en: `Making one video from ${job.video_clip_count} video ${job.video_clip_count === 1 ? 'clip' : 'clips'} and ${job.audio_clip_count} audio ${job.audio_clip_count === 1 ? 'clip' : 'clips'}. This takes from tens of seconds to a few minutes, depending on the length.`,
              ja: `映像${job.video_clip_count}本・音声${job.audio_clip_count}つから、1本の動画を作っています。動画の長さによって数十秒〜数分かかります。`,
            })
          }}
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.video" class="video">
        <video :class="job.video.orientation" :src="job.video.url" controls playsinline />
        <p class="total">
          {{
            t({
              en: `Video ${job.video_clip_count} (${job.transitions.filter((item) => item !== 'none').length} transitions) · audio ${job.audio_clip_count} · ${job.video.aspect_ratio} · ${job.video.width}×${job.video.height} · ${job.video.duration_seconds}s`,
              ja: `映像${job.video_clip_count}本（効果${job.transitions.filter((item) => item !== 'none').length}か所）・音声${job.audio_clip_count}つ・${job.video.aspect_ratio}・${job.video.width}×${job.video.height}・${job.video.duration_seconds}秒`,
            })
          }}
          <a :href="job.video.url" download>{{ t({ en: 'Download', ja: 'ダウンロード' }) }}</a>
        </p>
      </article>
    </template>

    <!-- 動画の作成・修正 -->
    <template v-else>
      <template v-if="job.status === 'running'">
        <div class="progress" role="progressbar" :aria-label="t({ en: 'Making the video', ja: '動画を作成中' })" />
        <p class="note">
          {{
            t({
              en: `The AI is ${job.source_video_id === null ? 'making' : 'editing'} the video. This takes from tens of seconds to a few minutes. It keeps going if you leave this screen, and you can come back from Jobs at any time.`,
              ja: `AIが動画を${job.source_video_id === null ? '作って' : '修正して'}います。数十秒〜数分かかります。この画面を離れても作成は続き、タスクのページからいつでも戻れます。`,
            })
          }}
        </p>
      </template>

      <p v-else-if="job.status === 'failed'" class="error" role="alert">{{ job.error }}</p>

      <article v-else-if="job.video" class="video">
        <video :class="job.video.orientation" :src="job.video.url" controls playsinline />
        <p class="total">
          {{
            t({
              en: `${job.video.aspect_ratio} · ${job.video.width}×${job.video.height} · ${job.video.duration_seconds}s${job.narration_asset_id ? ' · with narration audio' : ''}`,
              ja: `${job.video.aspect_ratio}・${job.video.width}×${job.video.height}・${job.video.duration_seconds}秒${job.narration_asset_id ? '・ナレーションの音声あり' : ''}`,
            })
          }}
          <a :href="job.video.url" download>{{ t({ en: 'Download', ja: 'ダウンロード' }) }}</a>
        </p>
        <!-- 別のタスクを開いたら、書きかけの指示を持ち越さない -->
        <VideoEditForm :key="job.video.id" :video-id="job.video.id" />
      </article>
    </template>

    <p v-if="narrationAsset" class="task-add-movie">
      <button type="button" class="link" @click="addNarrationToMovie">
        {{ t({ en: 'Add this narration to Movie Editor', ja: 'このナレーションを Movie Editor に追加する' }) }}
      </button>
    </p>

    <p v-if="movieCandidate" class="task-add-movie">
      <button type="button" class="link" @click="addToMovie">
        {{ t({ en: 'Add this video to Movie Editor', ja: 'この動画を Movie Editor に追加する' }) }}
      </button>
    </p>

    <div class="task-foot">
      <p class="task-id">{{ t({ en: 'Job ID', ja: 'ジョブID' }) }}: {{ job.id }}</p>
      <button type="button" class="link danger" @click="confirmRemove">
        {{ job.status === 'running' ? t({ en: 'Cancel and delete', ja: '取り消して削除' }) : t({ en: 'Delete this task', ja: 'このタスクを削除' }) }}
      </button>
    </div>
    <p v-if="removeError" class="error" role="alert">{{ removeError }}</p>
  </section>
</template>
