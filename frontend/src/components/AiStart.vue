<script setup lang="ts">
import { ref, useId } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useProjectStart } from '../composables/useProjectStart.ts'
import { useSavedScripts } from '../composables/useSavedScripts.ts'
import { MAX_THEME_LENGTH } from '../modules/scriptDraft.ts'
import SavedScriptList from './SavedScriptList.vue'

// AIの台本から始める欄。書いた文か、保存した台本から作品を作る。ここではまだAIを呼ばない
const { creating, startWithAi, startWithScript } = useProjectStart()
const { scripts } = useSavedScripts()
const { t } = useLocale()

const inputId = useId()
const idea = ref('')
// 保存した台本の一覧を開いているか
const scriptsOpen = ref(false)

async function onAi() {
  const theme = idea.value.trim()
  if (theme && (await startWithAi(theme))) idea.value = ''
}
</script>

<template>
  <form class="project-start" @submit.prevent="onAi">
    <h3>
      <label :for="inputId">{{ t({ en: 'Make a video from an AI script', ja: 'AIの台本から動画を作る' }) }}</label>
      <small>{{ t({ en: 'Costs money', ja: '料金がかかります' }) }}</small>
    </h3>
    <div class="project-idea">
      <input :id="inputId" v-model="idea" type="text" :maxlength="MAX_THEME_LENGTH" required :placeholder="t({ en: 'What kind of video?', ja: 'どんな動画にしますか' })" />
      <button type="submit" class="button" :disabled="creating">{{ t({ en: 'Write a script', ja: '台本を作る' }) }}</button>
    </div>
    <template v-if="scripts.length > 0">
      <button type="button" class="button-quiet" :aria-expanded="scriptsOpen" @click="scriptsOpen = !scriptsOpen">
        {{ t({ en: `Use a saved script (${scripts.length})`, ja: `保存した台本を使う（${scripts.length}）` }) }}
      </button>
      <SavedScriptList v-if="scriptsOpen" :disabled="creating" @choose="startWithScript" />
    </template>
  </form>
</template>
