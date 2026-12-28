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

// 削除したもののファイルの移し先と、もとの場所（backend/data/ の中のフォルダー）
const TRASH_FOLDERS: { folder: string; label: Localized }[] = [
  { folder: 'assets', label: { en: 'Assets', ja: '素材' } },
  { folder: 'videos', label: { en: 'Videos', ja: '作った動画' } },
  { folder: 'scripts', label: { en: 'Scripts', ja: '台本' } },
  { folder: 'beats', label: { en: 'Beats', ja: 'ビート' } },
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
              en: 'Right after you delete something, you can bring it back with "Undo" at the bottom of the screen. Once that message is gone, move the file from the trash folder back to where it was, then reload this page.',
              ja: '削除したものは、直後なら画面の下に出る「元に戻す」で戻せます。知らせが消えたあとは、ごみ箱のフォルダーのファイルをもとの場所へ移してから、画面を再読み込みします。',
            })
          }}
        </p>
        <ul>
          <li v-for="item in TRASH_FOLDERS" :key="item.folder">
            {{ t(item.label) }}: <code>backend/data/trash/{{ item.folder }}/</code> →
            <code>backend/data/{{ item.folder }}/</code>
          </li>
        </ul>
        <p>
          {{
            t({
              en: 'For assets and videos, move the .json file with the same name too, if there is one. File names are IDs, so to find the right one, open the .json file; it contains the name you see on screen.',
              ja: '素材と作った動画は、同じ名前の .json のファイルがあれば、一緒に移します。ファイル名は番号なので、どれか分からないときは .json を開くと、画面に出ていた名前が書いてあります。',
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
          {{ saving ? t({ en: 'Saving…', ja: '保存中…' }) : t({ en: 'Save', ja: '保存' }) }}
        </button>
      </form>

      <p v-if="notice" class="note">{{ notice }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </template>
  </section>
</template>
