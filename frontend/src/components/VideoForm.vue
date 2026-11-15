<script setup lang="ts">
import { useVideoForm } from '../composables/useVideoForm.ts'
import { MAX_SECONDS, MIN_SECONDS, NARRATOR_VOICES, ORIENTATIONS } from '../modules/video.ts'
import type { Script } from '../types/api.ts'

// scriptProblem は、手で直した台本をAIに渡せない理由。渡せるなら空文字
const props = defineProps<{ script: Script; scriptProblem: string }>()

const {
  orientation,
  narratorVoice,
  subtitles,
  instructions,
  loading,
  error,
  totalSeconds,
  lengthOk,
  assets,
  referenceProblem,
  submit,
} = useVideoForm(() => props.script)
</script>

<template>
  <section>
    <h2>動画を作る</h2>

    <form class="script-form" @submit.prevent="submit">
      <fieldset class="choices">
        <legend>動画の向き</legend>
        <label v-for="option in ORIENTATIONS" :key="option.value" class="choice">
          <input v-model="orientation" type="radio" name="orientation" :value="option.value" />
          <span :class="['frame', option.value]" aria-hidden="true" />
          <span>
            {{ option.label }}（{{ option.size }}）<small>{{ option.use }}</small>
          </span>
        </label>
      </fieldset>

      <fieldset class="choices">
        <legend>ナレーターの声</legend>
        <label v-for="option in NARRATOR_VOICES" :key="option.value" class="choice">
          <input v-model="narratorVoice" type="radio" name="narrator-voice" :value="option.value" />
          <span>{{ option.label }}</span>
        </label>
      </fieldset>

      <label class="check">
        <input v-model="subtitles" type="checkbox" />
        <span>字幕を入れる<small>ナレーションの文章を、そのまま画面に出します</small></span>
      </label>

      <label>
        映像への追加の指示（任意）
        <textarea
          v-model="instructions"
          placeholder="例: 暖色の朝の光で、落ち着いた雰囲気に"
          rows="2"
          maxlength="1000"
        />
      </label>

      <p v-if="!lengthOk" class="note">
        1回で作れる動画は{{ MIN_SECONDS }}〜{{ MAX_SECONDS }}秒です（この台本は合計{{ totalSeconds }}秒）。
        上の台本で、場面の長さを直すか場面を減らしてください。
      </p>

      <p v-if="assets.length > 0" class="note">
        上で選んだ参考素材（{{ assets.length }}点）を、台本と同じ番号で動画を作るAIにも渡します。
      </p>
      <p v-if="referenceProblem" class="note">{{ referenceProblem }}上の一覧から外してください。</p>

      <button type="submit" :disabled="loading || !lengthOk || referenceProblem !== '' || scriptProblem !== ''">
        {{ loading ? '依頼中…' : '動画を作成' }}
      </button>
    </form>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
