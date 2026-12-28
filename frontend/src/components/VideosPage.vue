<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import VideoDialog from './VideoDialog.vue'
import VideoGrid from './VideoGrid.vue'

const { videos, loading, loadError, selected, reload, openVideo, closeVideo } = useVideoLibrary()
const { go } = useNavigation()
const { t } = useLocale()

// 開くたびに最新の一覧を取る
onMounted(reload)
// ほかの画面に移ったら閉じる。戻ってきたときに、いきなり再生が始まらないようにする
onUnmounted(closeVideo)
</script>

<template>
  <section class="videos-page">
    <h2>{{ t({ en: 'Videos', ja: '作った動画' }) }}</h2>
    <div class="grid-head">
      <small>{{
        loading
          ? t({ en: 'Loading…', ja: '読み込み中…' })
          : t({ en: `${videos.length} ${videos.length === 1 ? 'video' : 'videos'}`, ja: `${videos.length}本` })
      }}</small>
      <button type="button" class="link" :disabled="loading" @click="reload">{{ t({ en: 'Reload', ja: '再読み込み' }) }}</button>
    </div>

    <p v-if="loadError" class="error" role="alert">{{ loadError }}</p>
    <p v-else-if="!loading && videos.length === 0" class="placeholder">
      {{
        t({
          en: 'No videos yet. Videos you make in Movie Editor, Shorts and AI Video appear here.',
          ja: 'まだ動画がありません。Movie Editor・Shorts・AI Video で作った動画が、ここに並びます。',
        })
      }}
      <a href="#/projects" @click.prevent="go('projects')">{{ t({ en: 'Make a video from Projects →', ja: '「作品」で動画を作り始める →' }) }}</a>
    </p>

    <VideoGrid :videos="videos" @pick="openVideo($event.id)" />

    <!-- 別の動画を開いたら、書きかけの名前や指示を持ち越さない -->
    <VideoDialog v-if="selected" :key="selected.id" :video="selected" @close="closeVideo" />
  </section>
</template>
