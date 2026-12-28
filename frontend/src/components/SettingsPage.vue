<script setup lang="ts">
import { onMounted } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useAppSettings } from '../composables/useAppSettings.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { CANNOT_CONNECT } from '../modules/apiError.ts'
import { API_STATE_LABELS } from '../modules/apiHealth.ts'
import { LOCALES, type Localized } from '../modules/i18n.ts'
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

// 「困ったとき」に出すコマンド。画面のほかの場所には書かず、ここだけに置く
const COMMANDS: { command: string; text: Localized }[] = [
  {
    command: 'docker compose ps',
    text: {
      en: 'Shows what is running. If backend (the app itself) is not listed, it has stopped.',
      ja: '動いているか確かめます。一覧に backend（アプリの本体）が無ければ、止まっています。',
    },
  },
  {
    command: 'docker compose up --build -d',
    text: { en: 'Rebuilds and starts the app.', ja: 'アプリを作り直して、起動します。' },
  },
  {
    command: 'docker compose logs backend',
    text: { en: 'Shows the log, where you can find why something failed.', ja: 'ログを出します。失敗した原因を調べられます。' },
  },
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
        <h3>{{ t({ en: 'App status', ja: 'アプリの状態' }) }}</h3>
        <p class="connection">
          <span :class="['status', api]">{{ t(API_STATE_LABELS[api]) }}</span>
          <button type="button" class="link" :disabled="api === 'checking'" @click="check">
            {{ t({ en: 'Check again', ja: '確認し直す' }) }}
          </button>
        </p>
        <p v-if="api === 'error'" class="note">
          {{ t(CANNOT_CONNECT) }}
          {{
            t({
              en: 'If you have just started it, wait a moment and click "Check again".',
              ja: '起動したばかりなら、少し待ってから「確認し直す」を押してください。',
            })
          }}
        </p>
      </section>

      <!-- ほかの画面のエラーの文から案内するので、つながっているときも出しておく -->
      <section class="settings-section">
        <h3>{{ t({ en: 'Troubleshooting', ja: '困ったとき' }) }}</h3>
        <p>
          {{
            t({
              en: 'Check that Docker is running, then run these commands in a terminal, in the folder that contains compose.yaml.',
              ja: 'Docker が動いているか確かめてから、compose.yaml のあるフォルダーで、ターミナルから次のコマンドを実行します。',
            })
          }}
        </p>
        <ul>
          <li v-for="item in COMMANDS" :key="item.command">
            <code>{{ item.command }}</code><br />
            {{ t(item.text) }}
          </li>
        </ul>
        <p>
          {{
            t({
              en: 'To restore a deleted asset, move its file and the .json file with the same name from backend/data/trash/assets/ back to backend/data/assets/.',
              ja: '削除した素材を戻すには、backend/data/trash/assets/ にあるファイルを、同じ名前の .json のファイルと一緒に backend/data/assets/ へ移します。',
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
