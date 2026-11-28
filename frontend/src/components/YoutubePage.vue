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

const { target, clearVideo, useVideo } = useYoutubeWorkspace()
const { tab, createTab, goCreate } = useNavigation()

// URL を読み込んで範囲を決めている間は、取り込み済みの一覧を隠す（2つの動画が並んで迷わないように）
const editing = ref(false)
// 取り込み済みを全部出すか、直近の数件だけにするか
const showAll = ref(false)

// この画面を開き直すたびに一覧を作り直し、取り込んだばかりの動画も出す
const gridKey = ref(0)
watch([tab, createTab], ([nextTab, nextCreateTab]) => {
  if (nextTab === 'create' && nextCreateTab === 'youtube') gridKey.value++
})
// 編集画面から選ぶ画面に戻ったときも、一覧を作り直す
watch(target, (next) => {
  if (!next) gridKey.value++
})
</script>

<template>
  <section class="youtube-page">
    <!-- 動画を選ぶ画面。選んだら編集画面に移る。取り込みの入力は、編集している間も消さずに残しておく -->
    <div v-show="!target" class="youtube-picker">
      <h2>YouTubeから縦型動画を作る</h2>
      <p class="note">AIを使わないので料金はかかりません（1回{{ MAX_IMPORT_SECONDS }}秒まで）</p>

      <div class="script-form">
        <YoutubeImport @editing="editing = $event" />

        <AssetGrid
          v-if="!editing && !target"
          :key="gridKey"
          class="recent-videos"
          action="pick"
          kind="video"
          :limit="showAll ? undefined : RECENT_COUNT"
          @pick="useVideo($event)"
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

      <p class="create-switch">
        URLがない場合は
        <a href="#/create/script" @click.prevent="goCreate('script')">AIで動画を作る →</a>
      </p>
    </div>

    <!-- 別の動画を選んだら、入力を初期値に戻す -->
    <LayoutForm
      v-if="target"
      :key="target.asset.id"
      :asset="target.asset"
      :initial-title="target.title"
      :initial-artist="target.artist"
      @back="clearVideo"
    />
  </section>
</template>
