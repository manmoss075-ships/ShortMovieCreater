<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { FIELD_HELP } from '../modules/script.ts'
import type { Scene } from '../types/api.ts'
import AppIcon from './AppIcon.vue'

// 場面の、撮り方の細かい欄（カメラ・被写体など）と、動画を作るAIに渡すプロンプト。作品の中の台本で使う
const scene = defineModel<Scene>({ required: true })

const { t } = useLocale()
</script>

<template>
  <label>
    {{ t({ en: 'Camera', ja: 'カメラ' }) }}
    <input v-model="scene.camera" type="text" />
    <small>{{ t(FIELD_HELP.camera) }}</small>
  </label>

  <!-- 被写体・動作・環境・スタイルは、ふだんは畳んでおく -->
  <details class="scene-details">
    <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Subject, action, setting and style', ja: '被写体・動作・環境・スタイル' }) }}</summary>
    <label>
      {{ t({ en: 'Subject', ja: '被写体' }) }}
      <textarea v-model="scene.subject" rows="2" />
      <small>{{ t(FIELD_HELP.subject) }}</small>
    </label>
    <label>
      {{ t({ en: 'Action', ja: '動作' }) }}
      <textarea v-model="scene.action" rows="2" />
      <small>{{ t(FIELD_HELP.action) }}</small>
    </label>
    <label>
      {{ t({ en: 'Setting', ja: '環境' }) }}
      <textarea v-model="scene.environment" rows="2" />
      <small>{{ t(FIELD_HELP.environment) }}</small>
    </label>
    <label>
      {{ t({ en: 'Style', ja: 'スタイル' }) }}
      <textarea v-model="scene.visual_style" rows="2" />
      <small>{{ t(FIELD_HELP.sceneStyle) }}</small>
    </label>
  </details>

  <label>
    Video Prompt
    <textarea v-model="scene.video_prompt" class="scene-prompt" rows="4" lang="en" />
    <small>{{ t(FIELD_HELP.videoPrompt) }}</small>
  </label>
</template>
