<script setup lang="ts">
import { ref, watch } from 'vue'
import { useAiVideo } from '../composables/useAiVideo.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useScriptForm } from '../composables/useScriptForm.ts'
import AssetPicker from './AssetPicker.vue'
import SavedScriptList from './SavedScriptList.vue'

import { DETAIL_FIELDS, hasDetails, SAMPLE_INPUT, THEME_POINTS } from '../modules/scenarioExample.ts'
import { FIELD_HELP, SCENE_PURPOSE_IDS, SCENE_PURPOSES } from '../modules/script.ts'
import { MAX_SECONDS } from '../modules/video.ts'

const {
  theme,
  durationSeconds,
  instructions,
  details,
  busy,
  error,
  errorIn,
  script,
  revision,
  revisionHistory,
  sceneRevision,
  savedId,
  saved,
  totalSeconds,
  problem,
  submit,
  revise,
  reviseScene,
  toggleSceneRevision,
  addCharacter,
  removeCharacter,
  addScene,
  removeScene,
  save,
  open,
  forget,
} = useScriptForm()
const { goCreate } = useNavigation()
const { select } = useAiVideo()
const { t } = useLocale()

// 書き方の例の入力例を、入力欄に入れる。入力済みなら、書き換えてよいか確かめる
function applySample() {
  if (
    (theme.value.trim() || instructions.value.trim() || hasDetails(details.value)) &&
    !window.confirm(t({ en: 'Replace what you have entered with the example?', ja: '入力済みの内容を、例で置き換えますか？' }))
  ) {
    return
  }
  theme.value = t(SAMPLE_INPUT.theme)
  durationSeconds.value = SAMPLE_INPUT.seconds
  instructions.value = t(SAMPLE_INPUT.instructions)
  for (const field of DETAIL_FIELDS) details.value[field.key] = t(field.example)
  detailsOpen.value = true
}

// 詳細設定の欄を開いているか。何か書いてあれば開いておく
const detailsOpen = ref(hasDetails(details.value))
watch(details, (next) => {
  if (hasDetails(next)) detailsOpen.value = true
})

// 保存した台本を選んだ状態で、AI Video の画面を開く
function makeVideo() {
  if (!savedId.value) return
  select(savedId.value)
  goCreate('script')
}

// 開いている台本を書き換えていたら、開き直す前に確かめる
function openSaved(item: Parameters<typeof open>[0]) {
  if (
    script.value &&
    !saved.value &&
    !window.confirm(
      t({
        en: 'The script you are editing has unsaved changes. Open another script anyway?',
        ja: '今の台本に保存していない変更があります。別の台本を開きますか？',
      }),
    )
  ) {
    return
  }
  void open(item)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>

<template>
  <section>
    <h2>{{ t({ en: 'Write a script', ja: '台本を作る' }) }}</h2>

    <!-- 書き方の例。テーマと詳細設定に、どんな内容を書くとよいか（文は modules/scenarioExample.ts） -->
    <details class="scenario-example" open>
      <summary>{{ t({ en: 'How to write it (examples)', ja: '書き方の例' }) }}</summary>
      <div class="scenario-example-section">
        <h4>{{ t({ en: 'What to write in "Theme"', ja: '「テーマ」に書くとよいこと' }) }}</h4>
        <ul>
          <li v-for="point in THEME_POINTS" :key="point.what.en">
            <strong>{{ t(point.what) }}</strong>
            <span class="scenario-example-sample">{{ t({ en: `e.g. ${point.example.en}`, ja: `例: ${point.example.ja}` }) }}</span>
          </li>
        </ul>
      </div>
      <div class="scenario-example-section">
        <h4>{{ t({ en: 'What to write in "Details"', ja: '「詳細設定」に書くとよいこと' }) }}</h4>
        <ul>
          <li v-for="field in DETAIL_FIELDS" :key="field.key">
            <strong>{{ t(field.label) }}</strong>：{{ t(field.what) }}
            <span class="scenario-example-sample">{{ t({ en: `e.g. ${field.example.en}`, ja: `例: ${field.example.ja}` }) }}</span>
          </li>
        </ul>
      </div>
      <div class="scenario-example-section">
        <h4>{{ t({ en: 'Example input', ja: '入力例' }) }}</h4>
        <dl class="scenario-example-input">
          <dt>{{ t({ en: 'Theme', ja: 'テーマ' }) }}</dt>
          <dd>{{ t(SAMPLE_INPUT.theme) }}</dd>
          <dt>{{ t({ en: 'Length', ja: '長さ' }) }}</dt>
          <dd>{{ t({ en: `${SAMPLE_INPUT.seconds} s`, ja: `${SAMPLE_INPUT.seconds}秒` }) }}</dd>
          <dt>{{ t({ en: 'Additional instructions', ja: '追加の指示' }) }}</dt>
          <dd>{{ t(SAMPLE_INPUT.instructions) }}</dd>
          <template v-for="field in DETAIL_FIELDS" :key="field.key">
            <dt>{{ t(field.label) }}</dt>
            <dd>{{ t(field.example) }}</dd>
          </template>
        </dl>
        <button type="button" class="plain" @click="applySample">{{ t({ en: 'Use this example', ja: 'この例を入力欄に入れる' }) }}</button>
      </div>
    </details>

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

      <!-- 詳細設定（任意）。書いた項目だけを、台本を作るAIに渡す -->
      <details class="script-details" :open="detailsOpen" @toggle="detailsOpen = ($event.target as HTMLDetailsElement).open">
        <summary>{{ t({ en: 'Details (optional)', ja: '詳細設定（任意）' }) }}</summary>
        <div class="script-details-fields">
          <label v-for="field in DETAIL_FIELDS" :key="field.key">
            {{ t(field.label) }}
            <input
              v-model="details[field.key]"
              type="text"
              maxlength="300"
              :placeholder="t({ en: `e.g. ${field.example.en}`, ja: `例: ${field.example.ja}` })"
            />
          </label>
        </div>
      </details>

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
            en: 'The script is the scene-by-scene brief handed to the video AI. Each scene card holds what the narrator says and exactly what to film; the Video Prompt is passed to the video AI as is. Every field can be edited, and your edits are passed to the video AI and to script revisions.',
            ja: '台本は、動画を作るAIに渡す場面ごとの指示書です。場面のカードに、読み上げる文章と、何をどう映すかを書いてあり、Video Prompt がそのまま動画を作るAIに渡ります。どの欄も直接書き換えられ、書き換えた内容がそのまま、動画を作るAIと台本の作り直しに渡ります。',
          })
        }}
      </p>

      <label>
        {{ t({ en: 'Title', ja: 'タイトル' }) }}
        <input v-model="script.title" type="text" />
        <small>{{ t(FIELD_HELP.title) }}</small>
      </label>

      <!-- 動画全体で共有する設定。どの場面もこれにそろえる -->
      <fieldset class="script-global">
        <legend>{{ t({ en: 'Whole video', ja: '動画全体の設定' }) }}</legend>
        <label>
          {{ t({ en: 'Theme', ja: 'テーマ' }) }}
          <textarea v-model="script.theme" rows="2" />
          <small>{{ t(FIELD_HELP.theme) }}</small>
        </label>
        <label>
          {{ t({ en: 'Visual style', ja: '映像のスタイル' }) }}
          <textarea v-model="script.visual_style" rows="2" />
          <small>{{ t(FIELD_HELP.visualStyle) }}</small>
        </label>
        <div class="script-characters">
          <span class="script-characters-title">{{ t({ en: 'Characters', ja: '登場人物' }) }}</span>
          <small>{{ t(FIELD_HELP.characters) }}</small>
          <div v-for="(character, index) in script.characters" :key="index" class="script-character">
            <input
              v-model="character.name"
              type="text"
              :placeholder="t({ en: 'Name', ja: '名前' })"
              :aria-label="t({ en: `Name of character ${index + 1}`, ja: `人物${index + 1}の名前` })"
            />
            <textarea
              v-model="character.appearance"
              rows="2"
              :placeholder="t({ en: 'Look: age, build, hair, clothes…', ja: '見た目: 年齢感・体格・髪型・服装など' })"
              :aria-label="t({ en: `Look of character ${index + 1}`, ja: `人物${index + 1}の見た目` })"
            />
            <button type="button" class="plain" @click="removeCharacter(index)">{{ t({ en: 'Remove', ja: '外す' }) }}</button>
          </div>
          <button type="button" class="plain" @click="addCharacter">{{ t({ en: 'Add a character', ja: '人物を追加' }) }}</button>
        </div>
      </fieldset>

      <p class="total">
        {{
          t({
            en: `${script.scenes.length} ${script.scenes.length === 1 ? 'scene' : 'scenes'}, ${totalSeconds} seconds total`,
            ja: `${script.scenes.length}場面・合計${totalSeconds}秒`,
          })
        }}
      </p>
      <ol>
        <li v-for="(scene, index) in script.scenes" :key="index" class="scene-card">
          <!-- 場面の番号・役割・長さを1行に -->
          <div class="scene-head">
            <strong>{{ t({ en: `Scene ${index + 1}`, ja: `場面${index + 1}` }) }}</strong>
            <select v-model="scene.scene_purpose" :aria-label="t({ en: `Role of scene ${index + 1}`, ja: `場面${index + 1}の役割` })" :title="t(FIELD_HELP.scenePurpose)">
              <option v-for="purpose in SCENE_PURPOSE_IDS" :key="purpose" :value="purpose">{{ t(SCENE_PURPOSES[purpose]) }}</option>
            </select>
            <label class="scene-seconds">
              <input
                v-model.number="scene.seconds"
                class="seconds"
                type="number"
                min="1"
                step="0.5"
                :aria-label="t({ en: `Length of scene ${index + 1} (seconds)`, ja: `場面${index + 1}の長さ（秒）` })"
                :title="t(FIELD_HELP.seconds)"
              />
              {{ t({ en: 's', ja: '秒' }) }}
            </label>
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
            {{ t({ en: 'Narration', ja: 'ナレーション' }) }}
            <textarea v-model="scene.narration" rows="2" />
            <small>{{ t(FIELD_HELP.narration) }}</small>
          </label>

          <label>
            {{ t({ en: 'Subtitle', ja: '字幕' }) }}
            <textarea v-model="scene.subtitle" rows="2" />
            <small>{{ t(FIELD_HELP.subtitle) }}</small>
          </label>

          <label>
            {{ t({ en: 'Visual description', ja: '映像の描写' }) }}
            <textarea v-model="scene.visual_description" rows="3" />
            <small>{{ t(FIELD_HELP.visualDescription) }}</small>
          </label>

          <label>
            {{ t({ en: 'Camera', ja: 'カメラ' }) }}
            <input v-model="scene.camera" type="text" />
            <small>{{ t(FIELD_HELP.camera) }}</small>
          </label>

          <!-- 被写体・動作・環境・スタイルは、ふだんは畳んでおく -->
          <details class="scene-details">
            <summary>{{ t({ en: 'Subject, action, setting and style', ja: '被写体・動作・環境・スタイル' }) }}</summary>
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

          <div class="scene-actions">
            <button type="button" class="plain" @click="addScene(index)">
              {{ t({ en: 'Add a scene below', ja: 'この下に場面を追加' }) }}
            </button>
            <button type="button" class="plain" :aria-expanded="sceneRevision?.index === index" @click="toggleSceneRevision(index)">
              {{ t({ en: 'Rewrite this scene with AI', ja: 'この場面をAIで作り直す' }) }}
            </button>
          </div>
          <!-- この場面だけの作り直し。ほかの場面と、この場面の長さはそのまま残る -->
          <form v-if="sceneRevision?.index === index" class="scene-revision" @submit.prevent="reviseScene(index)">
            <label>
              {{ t({ en: 'Instructions for this scene (optional)', ja: 'この場面への指示（任意）' }) }}
              <textarea
                v-model="sceneRevision.text"
                rows="2"
                maxlength="1000"
                :placeholder="t({ en: 'e.g. Make the camera move slower', ja: '例: カメラの動きをもっとゆっくりに' })"
              />
              <small>
                {{
                  t({
                    en: 'Only this scene is rewritten. Other scenes and this scene’s length stay as they are. Left empty, the AI writes another version of this scene.',
                    ja: 'この場面だけを書き直します。ほかの場面と、この場面の長さはそのままです。空のまま押すと、この場面の別の案を作ります。',
                  })
                }}
              </small>
            </label>
            <button type="submit" :disabled="busy !== null || problem !== null">
              {{ busy === 'scene' ? t({ en: 'Rewriting…', ja: '作り直し中…' }) : t({ en: 'Rewrite this scene', ja: 'この場面を作り直す' }) }}
            </button>
            <p v-if="error && errorIn === 'scene'" class="error" role="alert">{{ error }}</p>
          </form>
        </li>
      </ol>

      <p v-if="problem" class="note">
        {{ t(problem) }}{{
          t({ en: ' Fix it to revise the script or make the video.', ja: '直すと、作り直しと動画の作成ができます。' })
        }}
      </p>

      <div class="script-save">
        <button type="button" :disabled="busy !== null" @click="save()">
          {{
            busy === 'save'
              ? t({ en: 'Saving…', ja: '保存中…' })
              : savedId
                ? t({ en: 'Save (overwrite)', ja: '上書き保存' })
                : t({ en: 'Save', ja: '保存' })
          }}
        </button>
        <button v-if="savedId" type="button" class="plain" :disabled="busy !== null" @click="save(true)">
          {{ t({ en: 'Save as a new script', ja: '別の台本として保存' }) }}
        </button>
        <p v-if="savedId && saved" class="saved-message" role="status">
          {{ t({ en: 'Saved.', ja: '保存しました。' }) }}
          <a href="#/create/script" @click.prevent="makeVideo">{{ t({ en: 'Make a video with AI Video →', ja: 'AI Video で動画にする →' }) }}</a>
        </p>
        <p v-else-if="savedId" class="hint">{{ t({ en: 'There are unsaved changes.', ja: '保存していない変更があります。' }) }}</p>
      </div>
      <p v-if="error && errorIn === 'save'" class="error" role="alert">{{ error }}</p>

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

    <h3>{{ t({ en: 'Saved scripts', ja: '保存した台本' }) }}</h3>
    <SavedScriptList :selected-id="savedId" :action-label="t({ en: 'Open', ja: '開く' })" deletable @choose="openSaved" @removed="forget" />
  </section>
</template>
