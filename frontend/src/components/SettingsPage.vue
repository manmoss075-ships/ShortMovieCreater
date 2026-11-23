<script setup lang="ts">
import { onMounted } from 'vue'
import { useAppSettings } from '../composables/useAppSettings.ts'
import type { Provider } from '../types/api.ts'

const { scriptProvider, saved, loading, saving, error, notice, load, save } = useAppSettings()

const PROVIDERS: { id: Provider; label: string; key: string }[] = [
  { id: 'openai', label: 'OpenAI', key: 'OPENAI_API_KEY' },
  { id: 'gemini', label: 'Gemini', key: 'GEMINI_API_KEY' },
]

// 開くたびに、保存してある値を読み直す
onMounted(load)
</script>

<template>
  <section class="settings-page">
    <h2>設定</h2>

    <form class="script-form" @submit.prevent="save">
      <fieldset class="choices">
        <legend>台本を作るAI</legend>
        <label v-for="item in PROVIDERS" :key="item.id" class="choice">
          <input v-model="scriptProvider" type="radio" name="script-provider" :value="item.id" :disabled="loading" />
          <span>
            {{ item.label }}
            <small>APIキー: {{ item.key }}</small>
          </span>
        </label>
      </fieldset>

      <button type="submit" :disabled="loading || saving || scriptProvider === saved">
        {{ saving ? '保存中…' : '保存' }}
      </button>
    </form>

    <p v-if="notice" class="note">{{ notice }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <p class="guide-note">
      選んだAIは backend/data/settings.json に保存し、「台本を作る」で使います。動画を作るAIは常に Gemini です。
      APIキーは backend/.env（または AWS Secrets Manager）に設定してください。
    </p>
  </section>
</template>
