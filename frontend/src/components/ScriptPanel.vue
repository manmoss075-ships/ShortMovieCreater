<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useProjectAiState } from '../composables/useProjectAiState.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { useProjectScript } from '../composables/useProjectScript.ts'
import { useReferences } from '../composables/useReferences.ts'
import { MAX_ASSETS, MAX_VIDEO_REFERENCE_IMAGES } from '../modules/asset.ts'
import { movieSeconds, type VoiceChoice, withNarration, withVisual } from '../modules/projectAi.ts'
import { DETAIL_FIELDS, hasDetails } from '../modules/scenarioExample.ts'
import { emptyScene, SCENE_PURPOSE_IDS, SCENE_PURPOSES, totalSeconds } from '../modules/script.ts'
import { MAX_INSTRUCTIONS_LENGTH, MAX_THEME_LENGTH, MIN_SCRIPT_SECONDS } from '../modules/scriptDraft.ts'
import { canGenerate, MAX_SECONDS } from '../modules/video.ts'
import type { Localized } from '../modules/i18n.ts'
import type { Asset, Scene } from '../types/api.ts'
import AiAction from './AiAction.vue'
import AiWaiting from './AiWaiting.vue'
import AppIcon from './AppIcon.vue'
import AssetPicker from './AssetPicker.vue'
import SceneShotFields from './SceneShotFields.vue'
import ScriptGlobalFields from './ScriptGlobalFields.vue'

const NO_ASSETS: Asset[] = []

// 作品の中で、AIに動画を作ってもらう欄。文を書く → 台本を作る → 直す → 動画を作る、の順に進む。
// 場面ごとに「映像」と「読み上げる文」だけを出し、ほかは「細かく決める」の中に置く
const { project, busy, autoConfirm, themeProblem, problem, lostReferences, write, makeVideo } = useProjectScript()
const { openId } = useProjectEditor()
const { orientation, videoClips } = useMovieEditor()
const { movieWait } = useProjectAiState()
const { aiPanel } = useEditorPanels()
const { t } = useLocale()
// 参考素材。無くなっているものがあれば、台本も動画も頼めない
const { missing, missingProblem } = useReferences(() => project.value?.assets ?? NO_ASSETS)
const aiInput = computed(() => (project.value && project.value.assets.length > 0 ? 'references' : 'text'))

const VOICE_LABELS: { value: VoiceChoice; label: Localized }[] = [
  { value: 'female', label: { en: 'Female', ja: '女性' } },
  { value: 'male', label: { en: 'Male', ja: '男性' } },
  { value: 'none', label: { en: 'No voice', ja: '声なし' } },
]
const BUSY_LABELS = {
  create: { en: 'Writing the script…', ja: '台本を書いています…' },
  revise: { en: 'Revising the script…', ja: '台本を直しています…' },
  scene: { en: 'Rewriting the scene…', ja: '場面を書き直しています…' },
}

const script = computed(() => project.value?.script ?? null)
const total = computed(() => (script.value ? totalSeconds(script.value) : 0))
const length = computed(() => (script.value ? movieSeconds(script.value) : null))
const signature = computed(() => JSON.stringify([project.value, orientation.value]))
const lengthProblem = computed<Localized | null>(() => {
  const seconds = project.value?.durationSeconds
  if (typeof seconds === 'number' && Number.isInteger(seconds) && seconds >= MIN_SCRIPT_SECONDS && seconds <= MAX_SECONDS) return null
  return { en: `Set the length to ${MIN_SCRIPT_SECONDS} to ${MAX_SECONDS} seconds.`, ja: `長さは${MIN_SCRIPT_SECONDS}〜${MAX_SECONDS}秒にしてください。` }
})

// 「細かく決める」は、何か決めてある作品を開いたときに開いておく。使っている間に中身を空にしても、閉じない
const detailsOpen = ref(false)
watch(
  () => (project.value ? openId.value : null),
  () => {
    const now = project.value
    detailsOpen.value = now !== null && (hasDetails(now.details) || now.instructions !== '' || now.assets.length > 0 || lostReferences.value?.projectId === openId.value)
  },
  { immediate: true },
)

function setScene(index: number, next: Scene) {
  if (script.value) script.value.scenes[index] = next
}

function textOf(event: Event): string {
  return (event.target as HTMLTextAreaElement).value
}

// 場面の書き直しの指示。欄を開いている場面だけ
const rewriting = ref<{ index: number; text: string } | null>(null)

function addScene(index: number) {
  script.value?.scenes.splice(index + 1, 0, emptyScene())
  rewriting.value = null
}

function removeScene(index: number) {
  script.value?.scenes.splice(index, 1)
  rewriting.value = null
}

async function rewrite() {
  const target = rewriting.value
  if (!target) return null
  const failed = await write('scene', target.text, target.index)
  if (!failed) rewriting.value = null
  return failed
}

const root = ref<HTMLElement | null>(null)

// 頼めたら、上に出る進み具合を見せる
async function onMake() {
  const failed = await makeVideo()
  if (!failed) root.value?.closest('.side-body')?.scrollTo({ top: 0 })
  return failed
}

const writeWhat: Localized = { en: 'Writes a script. No video is made yet.', ja: '台本を作ります。動画はまだ作りません。' }
const reviseWhat = computed<Localized>(() =>
  project.value?.revision.trim()
    ? { en: 'Revises the script as instructed.', ja: '台本を、指示のとおりに書き直します。' }
    : { en: 'Writes another version of the script.', ja: '同じ条件で、別の案の台本に書き直します。' },
)
const videoWhat = computed<Localized>(() => ({
  en: `Makes one ${length.value}-second video, then splits it into scenes and subtitles${videoClips.value.length > 0 ? ' after the current scenes' : ''}.`,
  ja: `${length.value}秒の動画を1本作り、できたら場面と字幕に分けて${videoClips.value.length > 0 ? '、今の場面の後ろに' : ''}入れます。`,
}))
</script>

<template>
  <div v-if="project" ref="root" class="script-panel">
    <div class="export-head">
      <h2>{{ t({ en: 'Have AI make a video', ja: 'AIに動画を作ってもらう' }) }}</h2>
      <button type="button" class="button-quiet" @click="aiPanel = null">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
    </div>
    <AiWaiting v-if="movieWait" :wait="movieWait" :label="{ en: 'Making the video', ja: '動画を作っています' }" />
    <template v-if="busy">
      <p role="status">{{ t(BUSY_LABELS[busy]) }}</p>
      <div class="progress" role="progressbar" :aria-label="t(BUSY_LABELS[busy])" />
      <p class="hint">{{ t({ en: 'Keep this page open until the script is written.', ja: '台本ができるまで、このページは閉じないでください。' }) }}</p>
    </template>

    <!-- 書いてもらっている間に直すと、できた台本で消えてしまうので、触れないようにする -->
    <fieldset class="script-fields" :disabled="busy !== null">
      <label class="side-field">
        <span class="side-label">{{ t({ en: 'What kind of video', ja: 'どんな動画にするか' }) }}</span>
        <textarea v-model="project.theme" rows="2" :maxlength="MAX_THEME_LENGTH" />
      </label>
      <details :open="detailsOpen">
        <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Set in detail', ja: '細かく決める' }) }}</summary>
        <label class="side-field">
          <span class="side-label">{{ t({ en: `Length (s, ${MIN_SCRIPT_SECONDS}–${MAX_SECONDS})`, ja: `長さ（${MIN_SCRIPT_SECONDS}〜${MAX_SECONDS}秒）` }) }}</span>
          <input v-model.number="project.durationSeconds" type="number" :min="MIN_SCRIPT_SECONDS" :max="MAX_SECONDS" step="1" />
        </label>
        <label class="side-field">
          <span class="side-label">{{ t({ en: 'Additional instructions', ja: '追加の指示' }) }}</span>
          <textarea v-model="project.instructions" rows="2" :maxlength="MAX_INSTRUCTIONS_LENGTH" />
        </label>
        <label v-for="field in DETAIL_FIELDS" :key="field.key" class="side-field">
          <span class="side-label">{{ t(field.label) }}</span>
          <input v-model="project.details[field.key]" type="text" maxlength="300" :placeholder="t({ en: `e.g. ${field.example.en}`, ja: `例: ${field.example.ja}` })" />
        </label>
        <div class="side-field">
          <span class="side-label">{{ t({ en: 'References for the AI', ja: '参考にする画像・動画' }) }}</span>
          <p v-if="lostReferences !== null && lostReferences.projectId === openId" class="hint" role="status">
            {{ t({ en: `${lostReferences.count} reference(s) of this script had been deleted, so they are left out.`, ja: `この台本の参考素材のうち${lostReferences.count}点は、削除されているので入っていません。` }) }}
          </p>
          <!-- 別の作品を開いたら、アップロードの途中のものを持ち越さない -->
          <AssetPicker :key="openId ?? ''" v-model="project.assets" :missing="missing" />
          <p class="hint">
            {{
              t({
                en: `Up to ${MAX_ASSETS}, shown to the AI for both the script and the video. A video can use up to ${MAX_VIDEO_REFERENCE_IMAGES} images, and 3 videos (1 if it is longer than 10 seconds). Only the first 3 seconds of a video are used.`,
                ja: `${MAX_ASSETS}点まで。台本にも動画にも、同じものをAIに見せます。動画を作るときに使えるのは、画像${MAX_VIDEO_REFERENCE_IMAGES}枚と、動画3本（10秒より長い動画を作るなら1本）までです。動画は先頭の3秒だけを使います。`,
              })
            }}
          </p>
        </div>
        <AiAction
          v-if="script"
          purpose="script"
          :label="{ en: 'Write a new script from the start', ja: '台本をはじめから作り直す' }"
          :what="{ en: 'Writes a new script. The current one is replaced.', ja: '台本を新しく作ります。今の台本は無くなります。' }"
          :signature="signature"
          :input="aiInput"
          :problem="themeProblem ?? lengthProblem ?? missingProblem"
          :disabled="busy !== null"
          :run="() => write('create')"
        />
      </details>
      <AiAction
        v-if="!script"
        purpose="script"
        :label="{ en: 'Write the script', ja: '台本を作る' }"
        :what="writeWhat"
        :signature="signature"
        :input="aiInput"
        :problem="themeProblem ?? lengthProblem ?? missingProblem"
        :disabled="busy !== null"
        :auto="autoConfirm !== null && autoConfirm === openId"
        :run="() => write('create')"
        @auto="autoConfirm = null"
      />

      <template v-if="script">
        <h3>{{ t({ en: 'Script', ja: '台本' }) }}<span :class="{ over: !canGenerate(length ?? 0) }">{{ t({ en: `${total}s in all`, ja: `全部で${total}秒` }) }}</span></h3>
        <ol class="script-scenes">
          <li v-for="(scene, index) in script.scenes" :key="index">
            <strong>{{ t({ en: `Scene ${index + 1}`, ja: `場面${index + 1}` }) }}<span>{{ t({ en: `${scene.seconds}s`, ja: `${scene.seconds}秒` }) }}</span></strong>
            <label class="side-field">
              <span class="side-label">{{ t({ en: 'Picture', ja: '映像' }) }}</span>
              <textarea rows="3" :value="scene.visual_description" @input="setScene(index, withVisual(scene, textOf($event)))" />
            </label>
            <label v-if="project.voice !== 'none'" class="side-field">
              <span class="side-label">{{ t({ en: 'Words to read', ja: '読み上げる文' }) }}</span>
              <textarea rows="2" :value="scene.narration" @input="setScene(index, withNarration(scene, textOf($event)))" />
            </label>
            <details>
              <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Set in detail', ja: '細かく決める' }) }}</summary>
              <div class="side-row">
                <label>
                  {{ t({ en: 'Length (s)', ja: '長さ（秒）' }) }}
                  <input v-model.number="scene.seconds" type="number" min="1" step="0.5" />
                </label>
                <label>
                  {{ t({ en: 'Role', ja: '役割' }) }}
                  <select v-model="scene.scene_purpose">
                    <option v-for="purpose in SCENE_PURPOSE_IDS" :key="purpose" :value="purpose">{{ t(SCENE_PURPOSES[purpose]) }}</option>
                  </select>
                </label>
              </div>
              <label class="side-field">
                <span class="side-label">{{ t({ en: 'Subtitle', ja: '字幕' }) }}</span>
                <textarea v-model="scene.subtitle" rows="2" />
              </label>
              <div class="script-form"><SceneShotFields v-model="script.scenes[index]!" /></div>
              <div class="side-actions">
                <button type="button" class="button" @click="addScene(index)">{{ t({ en: 'Add a scene below', ja: 'この下に場面を足す' }) }}</button>
                <button type="button" class="button danger" :disabled="script.scenes.length === 1" @click="removeScene(index)">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
              </div>
              <button v-if="rewriting?.index !== index" type="button" class="button wide" @click="rewriting = { index, text: '' }">
                {{ t({ en: 'Rewrite this scene of the script with AI…', ja: 'この場面の台本をAIで書き直す…' }) }}
              </button>
              <template v-else>
                <label class="side-field">
                  <span class="side-label">{{ t({ en: 'How to change this scene (optional)', ja: 'この場面をどう直すか（任意）' }) }}</span>
                  <textarea v-model="rewriting.text" rows="2" :maxlength="MAX_INSTRUCTIONS_LENGTH" />
                </label>
                <AiAction
                  purpose="script"
                  :label="{ en: 'Rewrite this scene', ja: 'この場面を書き直す' }"
                  :what="{ en: `Rewrites only scene ${index + 1} of the script. No video is made yet.`, ja: `台本の場面${index + 1}だけを書き直します。動画はまだ作りません。` }"
                  :signature="`${signature}${rewriting.text}`"
                  :input="aiInput"
                  :problem="missingProblem"
                  :disabled="busy !== null"
                  :run="rewrite"
                />
              </template>
            </details>
          </li>
        </ol>
        <details>
          <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Settings for the whole video', ja: '動画全体を細かく決める' }) }}</summary>
          <label class="side-field">
            <span class="side-label">{{ t({ en: 'Title', ja: 'タイトル' }) }}</span>
            <input v-model="script.title" type="text" />
          </label>
          <div class="script-form"><ScriptGlobalFields v-model="project.script!" /></div>
        </details>
        <div class="side-field">
          <label class="side-field">
            <span class="side-label">{{ t({ en: 'How to change the script (optional)', ja: '台本をどう直すか（任意）' }) }}</span>
            <textarea v-model="project.revision" rows="2" :maxlength="MAX_INSTRUCTIONS_LENGTH" :placeholder="t({ en: 'e.g. Make the opening stronger', ja: '例: つかみをもっと強く' })" />
          </label>
          <AiAction
            purpose="script"
            :label="project.revision.trim() ? { en: 'Have AI revise the script', ja: 'AIに台本を直してもらう' } : { en: 'Have AI write another version', ja: 'AIに別の案を書いてもらう' }"
            :what="reviseWhat"
            :signature="signature"
            :input="aiInput"
            :problem="themeProblem ?? missingProblem"
            :disabled="busy !== null"
            :run="() => write('revise', project?.revision)"
          />
        </div>

        <div class="side-field">
          <span class="side-label">{{ t({ en: 'Voice in the video', ja: '動画の声' }) }}</span>
          <div class="segments" role="group" :aria-label="t({ en: 'Voice in the video', ja: '動画の声' })">
            <button v-for="option in VOICE_LABELS" :key="option.value" type="button" :aria-pressed="project.voice === option.value" @click="project.voice = option.value">{{ t(option.label) }}</button>
          </div>
        </div>
        <p v-if="project.orientation !== orientation" class="hint">
          {{ t({ en: 'The script was written for the other orientation, so the framing may not fit.', ja: '台本はもう一方の向きの画面に合わせて書かれているので、構図が合わないことがあります。' }) }}
        </p>
        <AiAction
          v-if="!movieWait"
          purpose="video"
          :label="{ en: 'Make the video from this script', ja: 'この台本で動画を作る' }"
          :what="videoWhat"
          :signature="signature"
          :seconds="length"
          :input="aiInput"
          :problem="problem ?? missingProblem"
          :disabled="busy !== null"
          :run="onMake"
        />
      </template>
    </fieldset>
  </div>
</template>
