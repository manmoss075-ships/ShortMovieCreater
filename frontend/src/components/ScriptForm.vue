<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useScriptForm } from '../composables/useScriptForm.ts'
import AssetPicker from './AssetPicker.vue'
import VideoForm from './VideoForm.vue'

import { FIELD_HELP } from '../modules/script.ts'
import { MAX_SECONDS, MIN_SECONDS } from '../modules/video.ts'
import { MAX_IMPORT_SECONDS } from '../modules/youtube.ts'

const {
  theme,
  durationSeconds,
  instructions,
  busy,
  error,
  errorIn,
  script,
  revision,
  revisionHistory,
  totalSeconds,
  problem,
  submit,
  revise,
  addScene,
  removeScene,
} = useScriptForm()
const { goCreate } = useNavigation()
const { t, locale } = useLocale()
</script>

<template>
  <section>
    <p class="create-back">
      <a href="#/create/youtube" @click.prevent="goCreate('youtube')">← {{ t({ en: 'Back to editing a YouTube video', ja: 'YouTubeの動画を加工に戻る' }) }}</a>
    </p>
    <h2>{{ t({ en: 'Make an AI video', ja: 'AI動画を作る' }) }}</h2>

    <div class="guide">
      <p v-if="locale === 'ja'" class="guide-limit">
        AIで作れる動画は<strong>{{ MIN_SECONDS }}〜{{ MAX_SECONDS }}秒</strong>です（動画生成AIが1回で作れる長さの上限）。
        それより長い動画（{{ MAX_IMPORT_SECONDS }}秒まで）は、「YouTubeの動画を加工」で作れます（AIは使いません）。
      </p>
      <p v-else class="guide-limit">
        AI videos can be <strong>{{ MIN_SECONDS }}–{{ MAX_SECONDS }} seconds</strong> long (the most the video AI can make at once).
        Longer videos (up to {{ MAX_IMPORT_SECONDS }} seconds) can be made from a YouTube video instead, without AI.
      </p>
      <ol class="guide-steps">
        <li>
          <strong>{{ t({ en: 'Write a script', ja: '台本を作る' }) }}</strong>:
          {{
            t({
              en: 'Enter a theme and length and press "Write script", and the AI writes a scene-by-scene script.',
              ja: 'テーマと長さを入れて「台本を作成」を押すと、AIが場面ごとの台本を書きます。',
            })
          }}
        </li>
        <li>
          <strong>{{ t({ en: 'Edit the script', ja: '台本を直す' }) }}</strong>:
          {{
            t({
              en: 'You can edit the script directly, or ask the AI to revise it.',
              ja: '出てきた台本は直接書き換えられます。AIに直してもらうこともできます。',
            })
          }}
        </li>
        <li>
          <strong>{{ t({ en: 'Make the video', ja: '動画を作る' }) }}</strong>:
          {{
            t({
              en: 'Under "Make the video" below the script, choose the orientation, voice and subtitles, then press "Make video".',
              ja: '台本の下に出る「動画を作る」で、向き・声・字幕を選んで「動画を作成」を押します。',
            })
          }}
        </li>
        <li>
          <strong>{{ t({ en: 'Check the result', ja: 'できあがりを確かめる' }) }}</strong>:
          {{
            t({
              en: 'The video is made in the background (from tens of seconds to a few minutes) and appears in Tasks. You can play, download, or ask for changes to the finished video.',
              ja: '動画は裏で作られ（数十秒〜数分）、「タスク」に並びます。完成した動画は再生・ダウンロードでき、指示して直すこともできます。',
            })
          }}
        </li>
      </ol>
      <p class="guide-note">
        {{
          t({
            en: 'Scripts are written by OpenAI or Gemini (choose in Settings, the gear at the top right), and videos by Gemini. Making videos requires GEMINI_API_KEY.',
            ja: '台本はOpenAIかGemini（右上の歯車の「設定」で選べます）、動画はGeminiで作ります。動画まで作るには GEMINI_API_KEY が必要です。',
          })
        }}
      </p>
    </div>

    <form class="script-form" @submit.prevent="submit">
      <label>
        {{ t({ en: 'Theme', ja: 'テーマ' }) }}
        <textarea
          v-model="theme"
          :placeholder="t({ en: 'e.g. A 5-minute morning stretch', ja: '例: 朝5分でできるストレッチ' })"
          rows="2"
          maxlength="500"
          required
        />
      </label>

      <label>
        {{ t({ en: `Length (seconds, up to ${MAX_SECONDS})`, ja: `長さ（秒・${MAX_SECONDS}秒まで）` }) }}
        <input v-model.number="durationSeconds" class="seconds" type="number" min="5" :max="MAX_SECONDS" required />
      </label>

      <label>
        {{ t({ en: 'Additional instructions (optional)', ja: '追加の指示（任意）' }) }}
        <textarea
          v-model="instructions"
          :placeholder="t({ en: 'e.g. Casual tone, for office workers in their 20s', ja: '例: 20代の会社員向けに、くだけた口調で' })"
          rows="3"
          maxlength="1000"
        />
      </label>

      <AssetPicker />

      <button type="submit" :disabled="busy !== null">
        {{ busy === 'create' ? t({ en: 'Writing…', ja: '作成中…' }) : t({ en: 'Write script', ja: '台本を作成' }) }}
      </button>
    </form>

    <p v-if="error && errorIn === 'create'" class="error" role="alert">{{ error }}</p>

    <article v-if="script" class="script script-form">
      <h3>{{ t({ en: 'Script', ja: '台本' }) }}</h3>
      <p class="hint">
        {{
          t({
            en: 'The script is the brief handed to the video AI. Scenes are in playback order and follow a setup, development, twist and conclusion arc. Every field can be edited, and your edits are passed as-is to the video AI and to script revisions.',
            ja: '台本は、動画を作るAIに渡す指示書です。場面を再生順に並べてあり、全体で「起→承→転→結」の流れになっています。どの欄も直接書き換えられ、書き換えた内容がそのまま、動画を作るAIと台本の作り直しに渡ります。',
          })
        }}
      </p>

      <label>
        {{ t({ en: 'Title', ja: 'タイトル' }) }}
        <input v-model="script.title" type="text" />
        <small>{{ t(FIELD_HELP.title) }}</small>
      </label>

      <p class="total">
        {{
          t({
            en: `${script.scenes.length} ${script.scenes.length === 1 ? 'scene' : 'scenes'}, ${totalSeconds} seconds total`,
            ja: `${script.scenes.length}場面・合計${totalSeconds}秒`,
          })
        }}
      </p>
      <ol>
        <li v-for="(scene, index) in script.scenes" :key="index">
          <div class="scene-head">
            <strong>{{ t({ en: `Scene ${index + 1}`, ja: `場面${index + 1}` }) }}</strong>
            <button
              type="button"
              class="plain"
              :disabled="script.scenes.length === 1"
              @click="removeScene(index)"
            >
              {{ t({ en: 'Delete this scene', ja: 'この場面を削除' }) }}
            </button>
          </div>

          <label>
            {{ t({ en: 'Length (seconds)', ja: '長さ（秒）' }) }}
            <input v-model.number="scene.seconds" class="seconds" type="number" min="1" step="0.5" />
            <small>{{ t(FIELD_HELP.seconds) }}</small>
          </label>

          <label>
            {{ t({ en: 'Narration', ja: 'ナレーション' }) }}
            <textarea v-model="scene.narration" rows="2" />
            <small>{{ t(FIELD_HELP.narration) }}</small>
          </label>

          <label>
            {{ t({ en: 'Visuals', ja: '映像' }) }}
            <textarea v-model="scene.visual" rows="3" />
            <small>{{ t(FIELD_HELP.visual) }}</small>
          </label>

          <button type="button" class="plain" @click="addScene(index)">
            {{ t({ en: 'Add a scene below', ja: 'この下に場面を追加' }) }}
          </button>
        </li>
      </ol>

      <p v-if="problem" class="note">
        {{ t(problem) }}{{
          t({ en: ' Fix it to revise the script or make the video.', ja: '直すと、作り直しと動画の作成ができます。' })
        }}
      </p>

      <form class="script-form revision" @submit.prevent="revise">
        <h3>{{ t({ en: 'Ask the AI to revise the script', ja: 'AIに台本を直してもらう' }) }}</h3>
        <ul v-if="revisionHistory.length > 0" class="revision-history" :aria-label="t({ en: 'Previous instructions', ja: 'これまでの指示' })"
        >
          <li v-for="(text, index) in revisionHistory" :key="index">
            {{ text || t({ en: '(Asked for another version without instructions)', ja: '（指示なしで別の案を依頼）' }) }}
          </li>
        </ul>
        <label>
          {{ t({ en: 'Instructions for the script (optional)', ja: '台本への指示（任意）' }) }}
          <textarea
            v-model="revision"
            :placeholder="
              t({
                en: 'e.g. Make the hook stronger. Shorten the narration in scene 2',
                ja: '例: つかみをもっと強く。場面2のナレーションを短く',
              })
            "
            rows="2"
            maxlength="1000"
          />
          <small>
            {{
              t({
                en: 'The script above (including your edits) and these instructions are sent to the script AI. With instructions, it changes only that part. Left empty, it writes another version with the same conditions.',
                ja: '上の台本（手で直した内容を含む）と、この指示を、台本を作るAIに渡します。指示を書くと、そこだけを直します。空のまま押すと、同じ条件で別の案を作ります。',
              })
            }}
          </small>
        </label>
        <button type="submit" :disabled="busy !== null || problem !== null">
          {{
            busy === 'revise'
              ? t({ en: 'Revising…', ja: '作り直し中…' })
              : revision.trim()
                ? t({ en: 'Revise with instructions', ja: '指示して作り直す' })
                : t({ en: 'Try again (another version)', ja: '再実行（別の案）' })
          }}
        </button>
        <p v-if="error && errorIn === 'revise'" class="error" role="alert">{{ error }}</p>
      </form>
    </article>

    <!-- 動画用の設定は、台本を手で直しても選んだまま残す -->
    <VideoForm v-if="script" :script="script" :script-problem="problem" />
  </section>
</template>
