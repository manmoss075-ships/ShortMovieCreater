<script setup lang="ts">
import { useApiHealth } from '../composables/useApiHealth.ts'
import type { ApiState } from '../types/api.ts'
import ScriptForm from './ScriptForm.vue'

const LABELS: Record<ApiState, string> = {
  checking: '確認中…',
  ok: '接続OK',
  error: '接続できません',
}

const { api } = useApiHealth()
</script>

<template>
  <main>
    <h1>ShortMovieCreater</h1>
    <p>
      バックエンド: <span :class="['status', api]">{{ LABELS[api] }}</span>
    </p>
    <ScriptForm />
  </main>
</template>
