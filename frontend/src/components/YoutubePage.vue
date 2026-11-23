<script setup lang="ts">
import { ref, watch } from 'vue'
import { useNavigation } from '../composables/useNavigation.ts'
import { useYoutubeWorkspace } from '../composables/useYoutubeWorkspace.ts'
import { MAX_IMPORT_SECONDS } from '../modules/youtube.ts'
import AssetGrid from './AssetGrid.vue'
import LayoutForm from './LayoutForm.vue'
import YoutubeImport from './YoutubeImport.vue'

// 取り込み済みの動画を、ふだんは何件まで並べるか
const RECENT_COUNT = 4

const { target, clearVideo, toggleVideo } = useYoutubeWorkspace()
const { tab, createTab, goCreate } = useNavigation()

// 縦型にする動画のプレビュー。時間指定の字幕の「今の位置」に使う
const preview = ref<HTMLVideoElement | null>(null)
// URL を読み込んで範囲を決めている間は、取り込み済みの一覧と縦型のフォームを隠す（2つの動画が並んで迷わないように）
const editing = ref(false)
// 取り込み済みを全部出すか、直近の数件だけにするか
const showAll = ref(false)

// この画面を開き直すたびに一覧を作り直し、取り込んだばかりの動画も出す
const gridKey = ref(0)
watch([tab, createTab], ([nextTab, nextCreateTab]) => {
  if (nextTab === 'create' && nextCreateTab === 'youtube') gridKey.value++
})
</script>

<template>
  <section class="youtube-page">
    <h2>YouTubeの動画を加工</h2>
    <p class="note">URLから{{ MAX_IMPORT_SECONDS }}秒までを取り込み、縦型の動画にします（料金はかかりません）。</p>

    <div class="script-form">
      <!-- 取り込みの入力（プレーヤーと範囲）は、AI の画面を見ている間も残しておく -->
      <YoutubeImport @editing="editing = $event" />

      <AssetGrid
        v-if="!editing"
        :key="gridKey"
        class="recent-videos"
        action="pick"
        kind="video"
        :limit="showAll ? undefined : RECENT_COUNT"
        :picked-id="target?.asset.id ?? null"
        @pick="toggleVideo($event)"
      >
        <template #head>
          <div class="page-head">
            <h3>取り込み済みの動画</h3>
            <button type="button" class="link" @click="showAll = !showAll">
              {{ showAll ? `最近の${RECENT_COUNT}件だけ見る` : 'すべて見る' }}
            </button>
          </div>
        </template>
      </AssetGrid>
    </div>

    <article v-if="!editing && target" class="layout-target video">
      <div class="page-head">
        <h3>縦型にする動画</h3>
        <button type="button" class="link" @click="clearVideo">選び直す</button>
      </div>
      <video ref="preview" class="horizontal" :src="target.asset.url" controls playsinline />
      <!-- 別の動画を選んだら、入力を初期値に戻す -->
      <LayoutForm
        :key="target.asset.id"
        :asset-id="target.asset.id"
        :initial-title="target.title"
        :initial-artist="target.artist"
        :video="preview"
      />
    </article>

    <p class="create-switch">
      <a href="#/create/script" @click.prevent="goCreate('script')">AIで動画を作る →</a>
    </p>
  </section>
</template>
