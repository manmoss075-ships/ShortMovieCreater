<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useVideoForm } from '../composables/useVideoForm.ts'
import type { Localized } from '../modules/i18n.ts'
import { MAX_SECONDS, MIN_SECONDS, NARRATOR_VOICES, ORIENTATIONS } from '../modules/video.ts'
import type { Asset, Script, VideoOrientation } from '../types/api.ts'

// scriptProblem は、手で直した台本をAIに渡せない理由。渡せるなら null。
// assets は、台本を作ったときの参考素材（番号順）。動画を作るAIにも同じ番号で渡す。
// scriptOrientation は、台本を作ったときの向き（台本の構図はこの向きの画面に合わせてある）。動画の向きの初期値にする
const props = defineProps<{ script: Script; scriptProblem: Localized | null; assets: Asset[]; scriptOrientation: VideoOrientation }>()
const { t } = useLocale()

const {
  orientation,
  orientationMismatch,
  narratorVoice,
  subtitles,
  instructions,
  narrationAssetId,
  audioAssets,
  loadAudioAssets,
  loading,
  error,
  totalSeconds,
  lengthOk,
  assets,
  referenceProblem,
  submit,
} = useVideoForm(
  () => props.script,
  () => props.assets,
  () => props.scriptOrientation,
)
</script>

<template>
  <section>
    <h2>{{ t({ en: 'Make the video', ja: '動画を作る' }) }}</h2>

    <form class="script-form" @submit.prevent="submit">
      <fieldset class="choices">
        <legend>{{ t({ en: 'Orientation', ja: '動画の向き' }) }}</legend>
        <label v-for="option in ORIENTATIONS" :key="option.value" class="choice">
          <input v-model="orientation" type="radio" name="orientation" :value="option.value" />
          <span :class="['frame', option.value]" aria-hidden="true" />
          <span>
            {{ t(option.label) }}{{ t({ en: ` (${option.size})`, ja: `（${option.size}）` }) }}<small>{{ t(option.use) }}</small>
          </span>
        </label>
      </fieldset>
      <p v-if="orientationMismatch" class="note">
        {{
          t({
            en: 'This script was written for the other orientation, so the shots may not fit the frame. To match, change the orientation on the Scenario page and rewrite the script.',
            ja: 'この台本は、もう一方の向きの画面に合わせて書いてあるため、構図が画面に合わないことがあります。合わせるには、Scenario の画面で向きを変えて台本を書き直してください。',
          })
        }}
      </p>

      <label>
        {{ t({ en: 'Narration audio', ja: 'ナレーションの音声' }) }}
        <select v-model="narrationAssetId" @focus="loadAudioAssets">
          <option :value="null">{{ t({ en: 'None (the video AI reads the narration)', ja: 'なし（動画を作るAIが読み上げる）' }) }}</option>
          <option v-for="asset in audioAssets" :key="asset.id" :value="asset.id">
            {{ asset.title || asset.filename || asset.id }}
          </option>
        </select>
        <small>{{
          t({
            en: 'Lays an audio asset (for example one made on the Narration page) over the finished video. The video AI then does not read the narration; background music and ambient sound stay.',
            ja: '音声の素材（Narration の画面で作ったものなど）を、できた動画に重ねます。このとき動画を作るAIはナレーションを読み上げず、BGM や環境音は残ります。',
          })
        }}</small>
      </label>

      <fieldset v-if="narrationAssetId === null" class="choices">
        <legend>{{ t({ en: 'Narrator voice', ja: 'ナレーターの声' }) }}</legend>
        <label v-for="option in NARRATOR_VOICES" :key="option.value" class="choice">
          <input v-model="narratorVoice" type="radio" name="narrator-voice" :value="option.value" />
          <span>{{ t(option.label) }}</span>
        </label>
      </fieldset>

      <label class="check">
        <input v-model="subtitles" type="checkbox" />
        <span
          >{{ t({ en: 'Add subtitles', ja: '字幕を入れる' })
          }}<small>{{
            t({ en: 'Shows the narration text on screen as is', ja: 'ナレーションの文章を、そのまま画面に出します' })
          }}</small></span
        >
      </label>

      <label>
        {{ t({ en: 'Additional instructions for the visuals (optional)', ja: '映像への追加の指示（任意）' }) }}
        <textarea
          v-model="instructions"
          :placeholder="t({ en: 'e.g. Warm morning light, a calm mood', ja: '例: 暖色の朝の光で、落ち着いた雰囲気に' })"
          rows="2"
          maxlength="1000"
        />
      </label>

      <p v-if="!lengthOk" class="note">
        {{
          t({
            en: `A video can be ${MIN_SECONDS}–${MAX_SECONDS} seconds long at a time (this script totals ${totalSeconds} seconds). Edit the script to shorten scenes or remove some.`,
            ja: `1回で作れる動画は${MIN_SECONDS}〜${MAX_SECONDS}秒です（この台本は合計${totalSeconds}秒）。台本を直して、場面の長さを縮めるか場面を減らしてください。`,
          })
        }}
      </p>

      <p v-if="assets.length > 0" class="note">
        {{
          t({
            en: `The reference assets used for the script (${assets.length}) are also passed to the video AI, numbered the same.`,
            ja: `台本を作ったときの参考素材（${assets.length}点）を、同じ番号で動画を作るAIにも渡します。`,
          })
        }}
      </p>
      <p v-if="referenceProblem" class="note">
        {{ t(referenceProblem) }}{{
          t({ en: ' Edit the script and remove some references.', ja: '台本を直して、参考素材を外してください。' })
        }}
      </p>

      <button type="submit" :disabled="loading || !lengthOk || referenceProblem !== null || scriptProblem !== null">
        {{ loading ? t({ en: 'Requesting…', ja: '依頼中…' }) : t({ en: 'Make video', ja: '動画を作成' }) }}
      </button>
    </form>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
