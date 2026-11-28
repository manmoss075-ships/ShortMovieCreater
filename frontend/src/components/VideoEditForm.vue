<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useVideoEdit } from '../composables/useVideoEdit.ts'

const props = defineProps<{ videoId: string }>()

const { instructions, loading, error, submit } = useVideoEdit(() => props.videoId)
const { t } = useLocale()
</script>

<template>
  <section>
    <h3>{{ t({ en: 'Edit this video', ja: 'この動画を修正する' }) }}</h3>

    <form class="script-form" @submit.prevent="submit">
      <label>
        {{ t({ en: 'What to change', ja: 'どこをどう直すか' }) }}
        <textarea
          v-model="instructions"
          :placeholder="t({ en: 'e.g. Make the background a sunset sky', ja: '例: 背景を夕焼けの空にして' })"
          rows="2"
          maxlength="1000"
          required
        />
      </label>

      <button type="submit" :disabled="loading">
        {{ loading ? t({ en: 'Requesting…', ja: '依頼中…' }) : t({ en: 'Make edited video', ja: '修正した動画を作成' }) }}
      </button>
    </form>

    <p class="note">
      {{
        t({
          en: 'The edited video is made from this one as a new task. This video is kept as is.',
          ja: 'この動画をもとに、直した動画を新しいタスクとして作ります。この動画はそのまま残ります。',
        })
      }}
    </p>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
