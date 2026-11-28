<script setup lang="ts">
import { onMounted } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useAppSettings } from '../composables/useAppSettings.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { API_STATE_LABELS } from '../modules/apiHealth.ts'
import { LOCALES } from '../modules/i18n.ts'
import { hashOf, SETTINGS_TABS } from '../modules/navigation.ts'
import type { Provider, ScriptLanguage } from '../types/api.ts'
import GuidePage from './GuidePage.vue'

const { scriptProvider, scriptLanguage, uiLocale, changed, loading, saving, error, notice, load, save } = useAppSettings()
const { api, check } = useApiHealth()
const { tab, createTab, go } = useNavigation()
const { t } = useLocale()

const PROVIDERS: { id: Provider; label: string; key: string }[] = [
  { id: 'openai', label: 'OpenAI', key: 'OPENAI_API_KEY' },
  { id: 'gemini', label: 'Gemini', key: 'GEMINI_API_KEY' },
]

const LANGUAGES: { id: ScriptLanguage; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
]

// 開くたびに、保存してある値を読み直す
onMounted(load)
</script>

<template>
  <section class="settings-page">
    <h2>{{ t({ en: 'Settings', ja: '設定' }) }}</h2>

    <nav class="tabs settings-tabs" :aria-label="t({ en: 'Settings sections', ja: '設定の項目' })">
      <a
        v-for="item in SETTINGS_TABS"
        :key="item.id"
        :href="hashOf({ tab: item.id, createTab })"
        :class="['tab', { selected: tab === item.id }]"
        :aria-current="tab === item.id ? 'page' : undefined"
        @click.prevent="go(item.id)"
      >
        {{ t(item.label) }}
      </a>
    </nav>

    <GuidePage v-if="tab === 'guide'" />

    <template v-else>
      <section class="settings-section">
        <h3>{{ t({ en: 'Backend connection', ja: 'バックエンドとの接続' }) }}</h3>
        <p class="connection">
          <span :class="['status', api]">{{ t(API_STATE_LABELS[api]) }}</span>
          <button type="button" class="link" :disabled="api === 'checking'" @click="check">
            {{ t({ en: 'Check again', ja: '確認し直す' }) }}
          </button>
        </p>
        <p v-if="api === 'error'" class="note">
          {{
            t({
              en: 'The backend is not running or is still starting. Check its state with docker compose ps and its logs with docker compose logs backend.',
              ja: 'バックエンドが動いていないか、起動の途中です。docker compose ps で状態を、docker compose logs backend でログを確認してください。',
            })
          }}
        </p>
      </section>

      <form class="script-form" @submit.prevent="save">
        <h3>{{ t({ en: 'Display language', ja: '表示言語' }) }}</h3>
        <fieldset class="choices">
          <legend class="visually-hidden">{{ t({ en: 'Display language', ja: '表示言語' }) }}</legend>
          <label class="choice">
            <input v-model="uiLocale" type="radio" name="ui-locale" :value="null" :disabled="loading" />
            <span>{{ t({ en: 'Match the browser', ja: 'ブラウザーに合わせる' }) }}</span>
          </label>
          <label v-for="item in LOCALES" :key="item.id" class="choice">
            <input v-model="uiLocale" type="radio" name="ui-locale" :value="item.id" :disabled="loading" />
            <span>{{ item.label }}</span>
          </label>
        </fieldset>

        <h3>{{ t({ en: 'Script writing', ja: '台本の作成' }) }}</h3>
        <fieldset class="choices">
          <legend>AI</legend>
          <label v-for="item in PROVIDERS" :key="item.id" class="choice">
            <input v-model="scriptProvider" type="radio" name="script-provider" :value="item.id" :disabled="loading" />
            <span>
              {{ item.label }}
              <small>{{ t({ en: 'API key', ja: 'APIキー' }) }}: {{ item.key }}</small>
            </span>
          </label>
        </fieldset>

        <fieldset class="choices">
          <legend>{{ t({ en: 'Language', ja: '言語' }) }}</legend>
          <label v-for="item in LANGUAGES" :key="item.id" class="choice">
            <input v-model="scriptLanguage" type="radio" name="script-language" :value="item.id" :disabled="loading" />
            <span>{{ item.label }}</span>
          </label>
        </fieldset>

        <button type="submit" :disabled="loading || saving || !changed" :aria-busy="loading || saving">
          <!-- 表示言語を選ぶボタンなので、どちらの言語の人にも分かるよう英語で固定する -->
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
      </form>

      <p v-if="notice" class="note">{{ notice }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </template>
  </section>
</template>
