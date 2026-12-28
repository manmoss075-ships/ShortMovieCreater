<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { useProjects } from '../composables/useProjects.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import type { Video } from '../types/api.ts'

// 作った動画から、作品を開くボタン。作品から書き出した動画なら、その作品を開いて直せる。
// 作品になっていない動画は、編集の中身が残っていないので、動画をそのまま使う新しい作品を作る
const props = defineProps<{ video: Video }>()

const { projects } = useProjects()
const { openId, openProject } = useProjectEditor()
const { tab } = useNavigation()
const { creating, startError, startFromVideo } = useProjectStart()
const { t } = useLocale()

const project = computed(() => projects.value.find((item) => item.id === props.video.project_id) ?? null)
// その作品を直している画面から見ているときは、開くボタンを出さない
const here = computed(() => tab.value === 'project' && project.value?.id === openId.value)
</script>

<template>
  <div v-if="!here" class="new-project">
    <button v-if="project" type="button" class="quiet-button" @click="openProject(project.id)">
      {{ t({ en: 'Open the project of this video', ja: 'この動画の作品を開く' }) }}
    </button>
    <template v-else>
      <button type="button" class="quiet-button" :disabled="creating" @click="startFromVideo(video)">
        {{ t({ en: 'Start a new project with this video', ja: 'この動画で新しい作品を作る' }) }}
      </button>
      <small>{{
        t({
          en: 'The edit itself was not kept, so text and scenes already in the video cannot be changed.',
          ja: '編集の中身は残っていないので、動画に入っている文字や場面は直せません。',
        })
      }}</small>
      <p v-if="startError" class="error" role="alert">{{ t(startError) }}</p>
    </template>
  </div>
</template>
