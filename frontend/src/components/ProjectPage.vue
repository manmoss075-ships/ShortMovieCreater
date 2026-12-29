<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import AppIcon from './AppIcon.vue'
import MoviePage from './MoviePage.vue'

// 1つの作品を直す画面（「#/projects/<ID>」）。中身は MoviePage
const { phase, openError, reopen } = useProjectEditor()
const { session } = useMovieEditor()
const { go } = useNavigation()
const { t } = useLocale()
</script>

<template>
  <!-- 作品を開き直すたびに作り直し、開いていたメニューや鳴っていた音を、次の作品に持ち越さない -->
  <MoviePage v-if="phase === 'ready'" :key="session" />
  <section v-else class="project-opening">
    <p v-if="phase === 'loading'" class="placeholder" role="status">{{ t({ en: 'Opening the project…', ja: '作品を開いています…' }) }}</p>
    <template v-else-if="phase === 'failed'">
      <p v-if="openError" class="error" role="alert">{{ t(openError) }}</p>
      <button type="button" class="button" @click="reopen">{{ t({ en: 'Try again', ja: 'もう一度試す' }) }}</button>
    </template>
    <p>
      <a href="#/projects" @click.prevent="go('projects')"><AppIcon name="chevron-left" :size="16" />{{ t({ en: 'Projects', ja: '作品' }) }}</a>
    </p>
  </section>
</template>
