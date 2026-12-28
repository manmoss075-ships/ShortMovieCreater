<script setup lang="ts">
import { ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useYoutubeWorkspace } from '../composables/useYoutubeWorkspace.ts'
import { MAX_IMPORT_SECONDS, SHOW_YOUTUBE_IMPORT } from '../modules/youtube.ts'
import type { Asset } from '../types/api.ts'
import AssetGrid from './AssetGrid.vue'
import YoutubeImport from './YoutubeImport.vue'

// 取り込み済みの動画を、ふだんは何件まで並べるか
const RECENT_COUNT = 4

const { useVideo } = useYoutubeWorkspace()
const { tab, createTab, go } = useNavigation()
const { t } = useLocale()

// URL を読み込んで範囲を決めている間は、取り込み済みの一覧を隠す（2つの動画が並んで迷わないように）
const editing = ref(false)
// 取り込み済みを全部出すか、直近の数件だけにするか
const showAll = ref(false)

// この画面を開き直すたびに一覧を作り直し、取り込んだばかりの動画も出す
const gridKey = ref(0)
watch([tab, createTab], ([nextTab, nextCreateTab]) => {
  if (nextTab === 'create' && nextCreateTab === 'youtube') gridKey.value++
})

// 取り込み済みの動画を選んだら、「Shorts」の編集画面で縦型にする
function makeVertical(asset: Asset) {
  useVideo(asset)
  go('vertical')
}
</script>

<template>
  <section class="youtube-page">
    <div class="youtube-picker">
      <h2>Import</h2>
      <p v-if="SHOW_YOUTUBE_IMPORT" class="note">
        {{
          t({
            en: `Import part of a YouTube video. No AI is used, so it's free (up to ${MAX_IMPORT_SECONDS} seconds at a time).`,
            ja: `YouTubeの動画の一部を取り込みます。AIを使わないので料金はかかりません（1回${MAX_IMPORT_SECONDS}秒まで）`,
          })
        }}
      </p>

      <div class="script-form">
        <YoutubeImport v-if="SHOW_YOUTUBE_IMPORT" @editing="editing = $event" />

        <AssetGrid
          v-if="!editing"
          :key="gridKey"
          class="recent-videos"
          action="pick"
          kind="video"
          :limit="showAll ? undefined : RECENT_COUNT"
          @pick="makeVertical"
        >
          <template #head>
            <div class="page-head">
              <h3>{{ t({ en: 'Imported videos', ja: '取り込み済みの動画' }) }}</h3>
              <button type="button" class="link" @click="showAll = !showAll">
                {{
                  showAll
                    ? t({ en: `Show only the latest ${RECENT_COUNT}`, ja: `最近の${RECENT_COUNT}件だけ見る` })
                    : t({ en: 'See all', ja: 'すべて見る' })
                }}
              </button>
            </div>
          </template>
        </AssetGrid>
      </div>

      <p class="create-switch">
        {{ t({ en: 'No URL?', ja: 'URLがない場合は' }) }}
        <a href="#/script" @click.prevent="go('script')">{{ t({ en: 'Create a video with AI →', ja: 'AIで動画を作る →' }) }}</a>
      </p>
    </div>
  </section>
</template>
