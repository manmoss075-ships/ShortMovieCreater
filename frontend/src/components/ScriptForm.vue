<script setup lang="ts">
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
  provider,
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
</script>

<template>
  <section>
    <h2>台本を作る</h2>

    <div class="guide">
      <p class="guide-limit">
        AIで作れる動画は<strong>{{ MIN_SECONDS }}〜{{ MAX_SECONDS }}秒</strong>です（動画生成AIが1回で作れる長さの上限）。
        それより長い動画（{{ MAX_IMPORT_SECONDS }}秒まで）は、「YouTubeから取り込む」で作れます（AIは使いません）。
      </p>
      <ol class="guide-steps">
        <li><strong>台本を作る</strong>: テーマと長さを入れて「台本を作成」を押すと、AIが場面ごとの台本を書きます。</li>
        <li>
          <strong>台本を直す</strong>: 出てきた台本は直接書き換えられます。AIに直してもらうこともできます。
        </li>
        <li>
          <strong>動画を作る</strong>: 台本の下に出る「動画を作る」で、向き・声・字幕を選んで「動画を作成」を押します。
        </li>
        <li>
          <strong>できあがりを確かめる</strong>:
          動画は裏で作られ（数十秒〜数分）、「タスク」に並びます。完成した動画は再生・ダウンロードでき、指示して直すこともできます。
        </li>
      </ol>
      <p class="guide-note">
        台本はOpenAIかGemini、動画はGeminiで作ります。動画まで作るには GEMINI_API_KEY が必要です。
      </p>
    </div>

    <form class="script-form" @submit.prevent="submit">
      <label>
        テーマ
        <textarea
          v-model="theme"
          placeholder="例: 朝5分でできるストレッチ"
          rows="2"
          maxlength="500"
          required
        />
      </label>

      <div class="row">
        <label>
          長さ（秒・{{ MAX_SECONDS }}秒まで）
          <input v-model.number="durationSeconds" type="number" min="5" :max="MAX_SECONDS" required />
        </label>

        <label>
          AI
          <select v-model="provider">
            <option value="">既定</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Gemini</option>
          </select>
        </label>
      </div>

      <label>
        追加の指示（任意）
        <textarea
          v-model="instructions"
          placeholder="例: 20代の会社員向けに、くだけた口調で"
          rows="3"
          maxlength="1000"
        />
      </label>

      <AssetPicker />

      <button type="submit" :disabled="busy !== null">
        {{ busy === 'create' ? '作成中…' : '台本を作成' }}
      </button>
    </form>

    <p v-if="error && errorIn === 'create'" class="error" role="alert">{{ error }}</p>

    <article v-if="script" class="script script-form">
      <h3>台本</h3>
      <p class="hint">
        台本は、動画を作るAIに渡す指示書です。場面を再生順に並べてあり、全体で「起→承→転→結」の流れになっています。
        どの欄も直接書き換えられ、書き換えた内容がそのまま、動画を作るAIと台本の作り直しに渡ります。
      </p>

      <label>
        タイトル
        <input v-model="script.title" type="text" />
        <small>{{ FIELD_HELP.title }}</small>
      </label>

      <p class="total">{{ script.scenes.length }}場面・合計{{ totalSeconds }}秒</p>
      <ol>
        <li v-for="(scene, index) in script.scenes" :key="index">
          <div class="scene-head">
            <strong>場面{{ index + 1 }}</strong>
            <button
              type="button"
              class="plain"
              :disabled="script.scenes.length === 1"
              @click="removeScene(index)"
            >
              この場面を削除
            </button>
          </div>

          <label>
            長さ（秒）
            <input v-model.number="scene.seconds" class="seconds" type="number" min="1" step="0.5" />
            <small>{{ FIELD_HELP.seconds }}</small>
          </label>

          <label>
            ナレーション
            <textarea v-model="scene.narration" rows="2" />
            <small>{{ FIELD_HELP.narration }}</small>
          </label>

          <label>
            映像
            <textarea v-model="scene.visual" rows="3" />
            <small>{{ FIELD_HELP.visual }}</small>
          </label>

          <button type="button" class="plain" @click="addScene(index)">この下に場面を追加</button>
        </li>
      </ol>

      <p v-if="problem" class="note">{{ problem }}直すと、作り直しと動画の作成ができます。</p>

      <form class="script-form revision" @submit.prevent="revise">
        <h3>AIに台本を直してもらう</h3>
        <ul v-if="revisionHistory.length > 0" class="revision-history" aria-label="これまでの指示">
          <li v-for="(text, index) in revisionHistory" :key="index">{{ text }}</li>
        </ul>
        <label>
          台本への指示（任意）
          <textarea
            v-model="revision"
            placeholder="例: つかみをもっと強く。場面2のナレーションを短く"
            rows="2"
            maxlength="1000"
          />
          <small>
            上の台本（手で直した内容を含む）と、この指示を、台本を作るAIに渡します。
            指示を書くと、そこだけを直します。空のまま押すと、同じ条件で別の案を作ります。
          </small>
        </label>
        <button type="submit" :disabled="busy !== null || problem !== ''">
          {{ busy === 'revise' ? '作り直し中…' : revision.trim() ? '指示して作り直す' : '再実行（別の案）' }}
        </button>
        <p v-if="error && errorIn === 'revise'" class="error" role="alert">{{ error }}</p>
      </form>
    </article>

    <!-- 動画用の設定は、台本を手で直しても選んだまま残す -->
    <VideoForm v-if="script" :script="script" :script-problem="problem" />
  </section>
</template>
