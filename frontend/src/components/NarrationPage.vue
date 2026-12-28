<script setup lang="ts">
import { onMounted } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNarration } from '../composables/useNarration.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useSavedScripts } from '../composables/useSavedScripts.ts'
import { MAX_NARRATION_LINES, MAX_NARRATION_SECONDS, NARRATION_VOICES } from '../modules/narration.ts'
import { totalSeconds } from '../modules/script.ts'
import DraftNotice from './DraftNotice.vue'

const {
  theme,
  durationSeconds,
  instructions,
  scenarioId,
  scenario,
  script,
  voice,
  busy,
  error,
  errorIn,
  problem,
  draft,
  missing,
  startOver,
  write,
  addLine,
  removeLine,
  sortByStart,
  speak,
} = useNarration()
const { scripts, reload } = useSavedScripts()
const { goCreate } = useNavigation()
const { t } = useLocale()

// もとにする台本を選べるよう、保存した台本の一覧を読む
onMounted(() => void reload())
</script>

<template>
  <section>
    <h2>Narration</h2>
    <p class="hint">
      {{
        t({
          en: 'Have the AI write a narration script, edit it, and turn it into speech. The audio is saved as an audio asset, and you can lay it over an AI video (AI Video → Narration audio), or use it in Movie Editor and Shorts.',
          ja: 'ナレーションの台本をAIに書いてもらい、手で直してから音声にします。音声は音声の素材として保存され、AI動画に重ねたり（AI Video の「ナレーションの音声」）、Movie Editor や Shorts で使ったりできます。',
        })
      }}
    </p>

    <DraftNotice
      :resumed="draft.resumed.value"
      :missing="missing"
      :edited="draft.edited"
      :disabled="busy !== null"
      @start-over="startOver"
      @close-missing="missing = []"
    />

    <form class="script-form" @submit.prevent="write">
      <label>
        {{ t({ en: 'Base on a saved script (optional)', ja: 'もとにする台本（任意）' }) }}
        <select v-model="scenarioId">
          <option :value="null">{{ t({ en: 'None (write from the theme)', ja: 'なし（テーマから作る）' }) }}</option>
          <option v-for="item in scripts" :key="item.id" :value="item.id">
            {{ item.script.title || t({ en: '(Untitled)', ja: '（タイトルなし）' }) }}
          </option>
        </select>
        <small>{{
          t({
            en: 'With a script from Scenario, the narration follows its scene timing, so it lines up with the AI video made from that script.',
            ja: 'Scenario で保存した台本を選ぶと、場面の時刻に合わせて書くので、その台本から作ったAI動画にぴったり重なります。',
          })
        }}</small>
      </label>

      <label>
        {{ scenario ? t({ en: 'Theme (optional)', ja: 'テーマ（任意）' }) : t({ en: 'Theme', ja: 'テーマ' }) }}
        <textarea
          v-model="theme"
          :placeholder="
            scenario
              ? t({ en: 'Leave empty to use the script’s theme', ja: '空なら台本のテーマを使います' })
              : t({ en: 'e.g. A 5-minute morning stretch', ja: '例: 朝5分でできるストレッチ' })
          "
          rows="2"
          maxlength="500"
          :required="!scenario"
        />
      </label>

      <label v-if="!scenario">
        {{ t({ en: `Length (seconds, up to ${MAX_NARRATION_SECONDS})`, ja: `長さ（秒・${MAX_NARRATION_SECONDS}秒まで）` }) }}
        <input v-model.number="durationSeconds" class="seconds" type="number" min="3" :max="MAX_NARRATION_SECONDS" required />
      </label>
      <p v-else class="note">
        {{
          t({
            en: `Length: ${totalSeconds(scenario.script)} seconds (the length of the script)`,
            ja: `長さ: ${totalSeconds(scenario.script)}秒（台本の長さ）`,
          })
        }}
      </p>

      <label>
        {{ t({ en: 'Additional instructions (optional)', ja: '追加の指示（任意）' }) }}
        <textarea
          v-model="instructions"
          :placeholder="t({ en: 'e.g. Friendly tone, like talking to a friend', ja: '例: 友だちに話しかけるような、くだけた口調で' })"
          rows="3"
          maxlength="1000"
        />
      </label>

      <!-- 台本ができたら、主役のボタンは下の「音声を作成」に譲る -->
      <button type="submit" :class="{ plain: script }" :disabled="busy !== null">
        {{
          busy === 'write'
            ? t({ en: 'Writing…', ja: '作成中…' })
            : script
              ? t({ en: 'Write again', ja: 'もう一度作成' })
              : t({ en: 'Write narration', ja: 'ナレーションを作成' })
        }}
      </button>
    </form>

    <p v-if="error && errorIn === 'write'" class="error" role="alert">{{ error }}</p>

    <article v-if="script" class="script script-form">
      <h3>{{ t({ en: 'Narration script', ja: 'ナレーションの台本' }) }}</h3>
      <p class="hint">
        {{
          t({
            en: 'Each line is read aloud as written, starting at its time. Delivery and Voice style are instructions for the voice (in English). Every field can be edited.',
            ja: '行ごとに、開始の時刻から文章をそのまま読み上げます。「読み方」と「声の調子」は声への指示（英語）です。どの欄も書き換えられます。',
          })
        }}
      </p>

      <label>
        {{ t({ en: 'Title', ja: 'タイトル' }) }}
        <input v-model="script.title" type="text" />
        <small>{{ t({ en: 'Becomes the name of the audio asset.', ja: '音声の素材の名前になります。' }) }}</small>
      </label>
      <label>
        {{ t({ en: 'Voice style', ja: '声の調子' }) }}
        <input v-model="script.voice_style" type="text" lang="en" />
        <small>{{
          t({ en: 'Who is speaking, tone and pace. e.g. A calm, warm narrator', ja: '話し手の人物像・トーン・速さ。例: A calm, warm narrator' })
        }}</small>
      </label>

      <ol>
        <li v-for="(line, index) in script.lines" :key="index" class="scene-card">
          <div class="scene-head">
            <strong>{{ t({ en: `Line ${index + 1}`, ja: `${index + 1}行目` }) }}</strong>
            <label class="scene-seconds">
              <input
                v-model.number="line.start_seconds"
                class="seconds"
                type="number"
                min="0"
                :max="MAX_NARRATION_SECONDS"
                step="0.1"
                :aria-label="t({ en: `Start of line ${index + 1} (seconds)`, ja: `${index + 1}行目の開始（秒）` })"
                @change="sortByStart"
              />
              {{ t({ en: 's', ja: '秒から' }) }}
            </label>
            <button type="button" class="plain" @click="removeLine(index)">{{ t({ en: 'Delete this line', ja: 'この行を削除' }) }}</button>
          </div>
          <label>
            {{ t({ en: 'Text', ja: '文章' }) }}
            <textarea v-model="line.text" rows="2" />
          </label>
          <label>
            {{ t({ en: 'Delivery', ja: '読み方' }) }}
            <input v-model="line.delivery" type="text" lang="en" :placeholder="t({ en: 'e.g. excited, fast', ja: '例: excited, fast' })" />
          </label>
          <button
            type="button"
            class="plain"
            :disabled="script.lines.length >= MAX_NARRATION_LINES"
            @click="addLine(index)"
          >
            {{ t({ en: 'Add a line after this', ja: 'この後ろに行を追加' }) }}
          </button>
        </li>
      </ol>
      <button v-if="script.lines.length === 0" type="button" class="plain" @click="addLine(-1)">
        {{ t({ en: 'Add a line', ja: '行を追加' }) }}
      </button>

      <label>
        {{ t({ en: 'Voice', ja: '声' }) }}
        <select v-model="voice">
          <option v-for="option in NARRATION_VOICES" :key="option.value" :value="option.value">{{ t(option.label) }}</option>
        </select>
      </label>

      <p v-if="problem" class="note">{{ t(problem) }}</p>
      <button type="button" :disabled="busy !== null || problem !== null" @click="speak">
        {{ busy === 'speak' ? t({ en: 'Requesting…', ja: '依頼中…' }) : t({ en: 'Make the audio', ja: '音声を作成' }) }}
      </button>
      <p class="note">
        {{
          t({
            en: 'The voice AI is called once per line, so it is charged per line. When the audio is done, choose it on the AI Video page.',
            ja: '声を作るAIを行ごとに呼ぶため、料金は行の数だけかかります。できたら、AI Video の画面で選べます。',
          })
        }}
        <a href="#/create/script" @click.prevent="goCreate('script')">{{ t({ en: 'Open AI Video →', ja: 'AI Video を開く →' }) }}</a>
      </p>
      <p v-if="error && errorIn === 'speak'" class="error" role="alert">{{ error }}</p>
    </article>
  </section>
</template>
