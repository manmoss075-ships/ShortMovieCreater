<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useVideoLibrary } from '../composables/useVideoLibrary.ts'
import type { Localized } from '../modules/i18n.ts'
import type { Tab } from '../modules/navigation.ts'
import { SHOW_YOUTUBE_IMPORT } from '../modules/youtube.ts'
import VideoGrid from './VideoGrid.vue'
import YoutubeImport from './YoutubeImport.vue'

// 最近作った動画を、何本まで並べるか
const RECENT_COUNT = 4

// YouTube のほかの始め方
const STARTS: { tab: Exclude<Tab, 'project'>; title: Localized; note: Localized }[] = [
  {
    tab: 'vertical',
    title: { en: 'Make it vertical', ja: '縦型にする' },
    note: { en: 'Turn a video or an image into a vertical video with text', ja: '動画・画像に文字を入れて、縦型の動画にする' },
  },
  {
    tab: 'script',
    title: { en: 'Make one with AI', ja: 'AIで作る' },
    note: { en: 'Write a script and turn it into a video (costs money)', ja: '台本を作って動画にする（料金がかかります）' },
  },
]

const { tab, go } = useNavigation()
const { videos, reload, openVideo } = useVideoLibrary()
const { t } = useLocale()

const recent = computed(() => videos.value.slice(0, RECENT_COUNT))

// YouTube の動画の範囲を決めている間は、ほかの入口を隠す（Import の画面と同じ）
const editing = ref(false)
const youtube = ref<InstanceType<typeof YoutubeImport> | null>(null)

// 開くたびに、最近作った動画を取り直し、URL をすぐ貼れるようにする
async function onOpen() {
  void reload()
  await nextTick()
  youtube.value?.focusUrl()
}

onMounted(() => {
  if (tab.value === 'projects') void onOpen()
})
watch(tab, (next) => {
  if (next === 'projects') void onOpen()
})
</script>

<template>
  <section class="home-page">
    <h2>{{ t({ en: 'Make a video', ja: '動画を作る' }) }}</h2>

    <section v-if="SHOW_YOUTUBE_IMPORT">
      <h3>{{ t({ en: 'Start from a YouTube video', ja: 'YouTubeの動画から始める' }) }}</h3>
      <div class="script-form">
        <YoutubeImport ref="youtube" @editing="editing = $event" />
      </div>
    </section>

    <template v-if="!editing">
      <section>
        <h3 v-if="SHOW_YOUTUBE_IMPORT">{{ t({ en: 'Other ways to start', ja: 'ほかの始め方' }) }}</h3>
        <ul class="home-starts">
          <li v-for="start in STARTS" :key="start.tab">
            <a :href="`#/${start.tab}`" class="home-card" @click.prevent="go(start.tab)">
              <strong>{{ t(start.title) }}</strong>
              <small>{{ t(start.note) }}</small>
            </a>
          </li>
        </ul>
      </section>

      <section v-if="recent.length > 0">
        <div class="page-head">
          <h3>{{ t({ en: 'Recent videos', ja: '最近作った動画' }) }}</h3>
          <a href="#/videos" @click.prevent="go('videos')">{{ t({ en: 'See all', ja: 'すべて見る' }) }}</a>
        </div>
        <VideoGrid :videos="recent" @pick="openVideo($event.id)" />
      </section>
    </template>
  </section>
</template>
