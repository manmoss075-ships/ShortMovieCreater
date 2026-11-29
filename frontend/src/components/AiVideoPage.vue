<script setup lang="ts">
import { useAiVideo } from '../composables/useAiVideo.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useScriptForm } from '../composables/useScriptForm.ts'
import { SCENE_PURPOSES, totalSeconds } from '../modules/script.ts'
import { MAX_SECONDS, MIN_SECONDS } from '../modules/video.ts'
import { MAX_IMPORT_SECONDS } from '../modules/youtube.ts'
import SavedScriptList from './SavedScriptList.vue'
import VideoForm from './VideoForm.vue'

// 台本は Script の画面で作って保存し、ここでは保存した台本を選んで動画にする
const { selectedId, selected, assets, missing, assetError, problem, select } = useAiVideo()
const { script, saved, open } = useScriptForm()
const { go, goCreate } = useNavigation()
const { t, locale } = useLocale()

// 選んだ台本を Script の画面で開いて直す
function editSelected() {
  if (!selected.value) return
  if (
    script.value &&
    !saved.value &&
    !window.confirm(
      t({
        en: 'The script open on the Script page has unsaved changes. Open this script instead?',
        ja: 'Script の画面で開いている台本に、保存していない変更があります。この台本を開きますか？',
      }),
    )
  ) {
    return
  }
  void open(selected.value)
  go('script')
}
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
      <p class="guide-note">
        {{
          t({
            en: 'Choose a script you saved on the Script page, then choose the orientation, voice and subtitles. The video is made in the background (from tens of seconds to a few minutes) with Gemini and appears in Jobs. Making videos requires GEMINI_API_KEY.',
            ja: 'Script の画面で保存した台本を選び、向き・声・字幕を選んで作ります。動画はGeminiで裏で作られ（数十秒〜数分）、「Jobs」に並びます。動画を作るには GEMINI_API_KEY が必要です。',
          })
        }}
      </p>
    </div>

    <h3>{{ t({ en: 'Choose a script', ja: '台本を選ぶ' }) }}</h3>
    <SavedScriptList :selected-id="selectedId" :action-label="t({ en: 'Choose', ja: '選ぶ' })" @choose="(item) => select(item.id)" />
    <p class="create-switch">
      <a href="#/script" @click.prevent="go('script')">{{ t({ en: 'Write a new script →', ja: '新しく台本を作る →' }) }}</a>
    </p>

    <article v-if="selected" class="script script-form">
      <div class="scene-head">
        <h3>{{ selected.script.title || t({ en: '(Untitled)', ja: '（タイトルなし）' }) }}</h3>
        <button type="button" class="plain" @click="editSelected">{{ t({ en: 'Edit this script', ja: 'この台本を直す' }) }}</button>
      </div>
      <p class="total">
        {{
          t({
            en: `${selected.script.scenes.length} ${selected.script.scenes.length === 1 ? 'scene' : 'scenes'}, ${totalSeconds(selected.script)} seconds total`,
            ja: `${selected.script.scenes.length}場面・合計${totalSeconds(selected.script)}秒`,
          })
        }}
      </p>
      <!-- 動画全体で共有する設定 -->
      <dl v-if="selected.script.theme || selected.script.visual_style || selected.script.characters.length > 0" class="script-view">
        <template v-if="selected.script.theme">
          <dt>{{ t({ en: 'Theme', ja: 'テーマ' }) }}</dt>
          <dd>{{ selected.script.theme }}</dd>
        </template>
        <template v-if="selected.script.visual_style">
          <dt>{{ t({ en: 'Visual style', ja: '映像のスタイル' }) }}</dt>
          <dd>{{ selected.script.visual_style }}</dd>
        </template>
        <template v-for="(character, index) in selected.script.characters" :key="index">
          <dt>{{ character.name }}</dt>
          <dd>{{ character.appearance }}</dd>
        </template>
      </dl>
      <ol>
        <li v-for="(scene, index) in selected.script.scenes" :key="index" class="scene-card">
          <strong>{{ t({ en: `Scene ${index + 1}`, ja: `場面${index + 1}` }) }}</strong>
          {{ t({ en: ` · ${t(SCENE_PURPOSES[scene.scene_purpose])} · ${scene.seconds} s`, ja: `・${t(SCENE_PURPOSES[scene.scene_purpose])}・${scene.seconds}秒` }) }}
          <dl class="script-view">
            <dt>{{ t({ en: 'Narration', ja: 'ナレーション' }) }}</dt>
            <dd>{{ scene.narration }}</dd>
            <template v-if="scene.subtitle !== scene.narration">
              <dt>{{ t({ en: 'Subtitle', ja: '字幕' }) }}</dt>
              <dd>{{ scene.subtitle }}</dd>
            </template>
            <dt>Video Prompt</dt>
            <dd lang="en">{{ scene.video_prompt }}</dd>
          </dl>
          <!-- 映像の細かい設計は、ふだんは畳んでおく -->
          <details class="scene-details">
            <summary>{{ t({ en: 'Scene design', ja: '場面の設計' }) }}</summary>
            <dl class="script-view">
              <dt>{{ t({ en: 'Visual description', ja: '映像の描写' }) }}</dt>
              <dd>{{ scene.visual_description }}</dd>
              <dt>{{ t({ en: 'Subject', ja: '被写体' }) }}</dt>
              <dd>{{ scene.subject }}</dd>
              <dt>{{ t({ en: 'Action', ja: '動作' }) }}</dt>
              <dd>{{ scene.action }}</dd>
              <dt>{{ t({ en: 'Setting', ja: '環境' }) }}</dt>
              <dd>{{ scene.environment }}</dd>
              <dt>{{ t({ en: 'Camera', ja: 'カメラ' }) }}</dt>
              <dd>{{ scene.camera }}</dd>
              <dt>{{ t({ en: 'Style', ja: 'スタイル' }) }}</dt>
              <dd>{{ scene.visual_style }}</dd>
            </dl>
          </details>
        </li>
      </ol>
      <p v-if="problem" class="note">
        {{ t(problem) }}{{ t({ en: ' Edit the script to make the video.', ja: '台本を直すと、動画を作れます。' }) }}
      </p>
      <p v-if="missing > 0" class="note">
        {{
          t({
            en: `${missing} of the reference assets used for this script ${missing === 1 ? 'has' : 'have'} been deleted and will not be passed to the video AI.`,
            ja: `この台本の参考素材のうち${missing}点は削除されているため、動画を作るAIには渡しません。`,
          })
        }}
      </p>
      <p v-if="assetError" class="error" role="alert">{{ assetError }}</p>
    </article>

    <VideoForm v-if="selected" :script="selected.script" :script-problem="problem" :assets="assets" />
  </section>
</template>
