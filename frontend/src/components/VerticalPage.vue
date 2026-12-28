<script setup lang="ts">
import { ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useYoutubeWorkspace } from '../composables/useYoutubeWorkspace.ts'
import AssetGrid from './AssetGrid.vue'
import DraftNotice from './DraftNotice.vue'
import LayoutForm from './LayoutForm.vue'

// 取り込み済みの動画か素材の画像から1つを選び、縦型（9:16）の動画に組み立てる画面
const { target, clearVideo, useVideo, draft, carried, missing, uploading, uploadError, upload } = useYoutubeWorkspace()
const fileInput = ref<HTMLInputElement | null>(null)

// 選んだファイルをアップロードして、そのまま編集画面に移る
function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void upload(file)
}
const { tab, goCreate } = useNavigation()
const { t } = useLocale()

// この画面を開き直すたび・編集画面から選ぶ画面に戻るたびに一覧を作り直し、取り込んだばかりの動画も出す
const gridKey = ref(0)
watch(tab, (next) => {
  if (next === 'vertical') gridKey.value++
})
watch(target, (next) => {
  if (!next) gridKey.value++
})
</script>

<template>
  <section class="youtube-page">
    <!-- 動画を選ぶ画面。選んだら編集画面に移る -->
    <div v-if="!target" class="youtube-picker">
      <h2>Shorts</h2>
      <p class="note">
        {{
          t({
            en: 'Add text and subtitles to a video or an image and turn it into a vertical (9:16) video. No AI is used, so it\'s free.',
            ja: '動画か画像に文字や字幕を入れて、縦型（9:16）の動画にします。AIを使わないので料金はかかりません',
          })
        }}
      </p>

      <!-- 前に選んでいた素材がもう無いとき。入力は残っていて、次に選ぶ素材に引き継ぐ -->
      <DraftNotice
        :resumed="draft.resumed.value && carried !== null"
        :missing="missing"
        :edited="draft.edited"
        @start-over="clearVideo"
        @close-missing="missing = []"
      >
        {{
          t({
            en: 'Choose another video or image to pick up where you left off with the text and settings you entered.',
            ja: '別の動画・画像を選ぶと、入力した文字や設定を引き継いで続きから始められます',
          })
        }}
      </DraftNotice>

      <div class="script-form">
        <input ref="fileInput" class="visually-hidden" type="file" accept="image/*,video/*" tabindex="-1" aria-hidden="true" @change="onFile" />
        <button type="button" class="plain file-button" :disabled="uploading" @click="fileInput?.click()">
          {{ uploading ? t({ en: 'Uploading…', ja: 'アップロード中…' }) : t({ en: 'Upload an image or a video', ja: '画像・動画をアップロードして使う' }) }}
        </button>
        <p v-if="uploadError" class="error" role="alert">{{ uploadError }}</p>
        <AssetGrid :key="gridKey" class="recent-videos" action="pick" :kind="['video', 'image']" searchable @pick="useVideo($event)">
          <template #head>
            <div class="page-head">
              <h3>{{ t({ en: 'Choose a video or an image to make vertical', ja: '縦型にする動画・画像を選ぶ' }) }}</h3>
            </div>
          </template>
        </AssetGrid>
      </div>

      <p class="create-switch">
        {{ t({ en: 'No videos yet?', ja: '動画がまだ無い場合は' }) }}
        <a href="#/create/youtube" @click.prevent="goCreate('youtube')">{{ t({ en: 'Import from YouTube →', ja: 'YouTubeから取り込む →' }) }}</a>
      </p>
    </div>

    <!-- 別の動画を選んだら、入力を初期値に戻す -->
    <LayoutForm
      v-else
      :key="target.asset.id"
      :asset="target.asset"
      :initial-title="target.title"
      :initial-artist="target.artist"
      :initial-form="target.form"
      @back="clearVideo"
    />
  </section>
</template>
