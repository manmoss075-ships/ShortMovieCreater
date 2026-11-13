<script setup lang="ts">
import { useVideoEdit } from '../composables/useVideoEdit.ts'

const props = defineProps<{ videoId: string }>()

const { instructions, loading, error, submit } = useVideoEdit(() => props.videoId)
</script>

<template>
  <section>
    <h3>この動画を修正する</h3>

    <form class="script-form" @submit.prevent="submit">
      <label>
        どこをどう直すか
        <textarea
          v-model="instructions"
          placeholder="例: 背景を夕焼けの空にして"
          rows="2"
          maxlength="1000"
          required
        />
      </label>

      <button type="submit" :disabled="loading">
        {{ loading ? '依頼中…' : '修正した動画を作成' }}
      </button>
    </form>

    <p class="note">
      この動画をもとに、直した動画を新しいタスクとして作ります。この動画はそのまま残ります。
    </p>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
