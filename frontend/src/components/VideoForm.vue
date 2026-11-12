<script setup lang="ts">
import { useVideoForm } from '../composables/useVideoForm.ts'
import { MAX_SECONDS, MIN_SECONDS, ORIENTATIONS } from '../modules/video.ts'
import type { Script } from '../types/api.ts'

const props = defineProps<{ script: Script }>()

const { orientation, instructions, loading, error, video, totalSeconds, lengthOk, submit } = useVideoForm(
  () => props.script,
)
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
        台本の長さを変えて作り直してください。
      </p>

      <button type="submit" :disabled="loading || !lengthOk">
        {{ loading ? '作成中…（数分かかることがあります）' : '動画を作成' }}
      </button>
    </form>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <article v-if="video" class="video">
      <video :class="video.orientation" :src="video.url" controls playsinline />
      <p class="total">
        {{ video.aspect_ratio }}・{{ video.width }}×{{ video.height }}・{{ video.duration_seconds }}秒
        <a :href="video.url" download>ダウンロード</a>
      </p>
    </article>
  </section>
</template>
