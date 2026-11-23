<script setup lang="ts">
import { onMounted } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useAppSettings } from '../composables/useAppSettings.ts'
import { API_STATE_LABELS } from '../modules/apiHealth.ts'
import type { Provider } from '../types/api.ts'

const { scriptProvider, saved, loading, saving, error, notice, load, save } = useAppSettings()
const { api, check } = useApiHealth()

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

    <section class="settings-section">
      <h3>バックエンドとの接続</h3>
      <p class="connection">
        <span :class="['status', api]">{{ API_STATE_LABELS[api] }}</span>
        <button type="button" class="link" :disabled="api === 'checking'" @click="check">確認し直す</button>
      </p>
      <p v-if="api === 'error'" class="note">
        バックエンドが動いていないか、起動の途中です。docker compose ps で状態を、docker compose logs backend
        でログを確認してください。
      </p>
    </section>

    <h3>台本を作るAI</h3>

    <form class="script-form" @submit.prevent="save">
      <fieldset class="choices">
        <legend class="visually-hidden">台本を作るAI</legend>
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
      選んだAIは backend/data/settings.json に保存し、「AI動画を作る」で台本を作るときに使います。動画を作るAIは常に Gemini です。
      APIキーは backend/.env（または AWS Secrets Manager）に設定してください。
    </p>
  </section>
</template>
