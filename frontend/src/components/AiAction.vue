<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { type AiReason, useAiConfirm } from '../composables/useAiConfirm.ts'
import { useLocale } from '../composables/useLocale.ts'
import type { AiInput } from '../modules/aiPrice.ts'
import type { Localized } from '../modules/i18n.ts'
import type { AiPurpose } from '../types/api.ts'

// AIを呼ぶボタン。1回目に押すと、作るもの（what）と料金の目安を出し、もう1回押して、はじめて頼む（run）
const props = defineProps<{
  purpose: AiPurpose
  label: Localized
  what: Localized
  // 頼む中身。変わったら、目安を出し直す
  signature: string
  // 作る動画の長さ（秒）。動画でなければ省く
  seconds?: number | null
  // 依頼文のほかに渡すもの（参考素材・もとの動画）。省くと依頼文だけ
  input?: AiInput
  // 今は頼めない理由。頼めるなら null
  problem?: Localized | null
  // ほかのものを頼んでいる途中で、押せないか
  disabled?: boolean
  // 開いたときに、すぐ1回目を押したことにするか
  auto?: boolean
  run: () => Promise<AiReason | null>
}>()
const emit = defineEmits<{ auto: [] }>()

const { t } = useLocale()
const { state, reason, price, press, confirm, cancel } = useAiConfirm({
  purpose: () => props.purpose,
  seconds: () => props.seconds ?? null,
  input: () => props.input ?? 'text',
  signature: () => `${props.purpose}\n${props.seconds ?? ''}\n${props.signature}`,
  run: () => props.run(),
})

// 台本は書き終わるまで、ほかは頼み終わるまで待つ
const RUNNING: Localized = props.purpose === 'script' ? { en: 'Writing…', ja: '書いています…' } : { en: 'Asking…', ja: '頼んでいます…' }

const blocked = computed(() => props.disabled || Boolean(props.problem))

// 目安は、欄の下のほうに隠れないようにする
const root = ref<HTMLElement | null>(null)
watch(state, async (next) => {
  if (next !== 'confirm') return
  await nextTick()
  root.value?.scrollIntoView({ block: 'nearest' })
})

onMounted(() => {
  if (!props.auto) return
  emit('auto')
  if (!blocked.value) void press()
})
</script>

<template>
  <div ref="root" class="ai-action">
    <div v-if="state === 'confirm' && price" class="ai-confirm" role="group" :aria-label="t({ en: 'Check before asking the AI', ja: 'AIに頼む前の確かめ' })">
      <p role="status"><strong>{{ t(what) }}</strong><br />{{ t(price) }}</p>
      <div class="ai-confirm-buttons">
        <button type="button" class="quiet-button" :disabled="blocked" @click="confirm">{{ t({ en: 'Ask the AI', ja: 'この内容で頼む' }) }}</button>
        <button type="button" class="link" @click="cancel">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
      </div>
    </div>
    <template v-else>
      <button type="button" class="quiet-button wide" :disabled="blocked || state !== 'idle'" @click="press">
        {{ state === 'checking' ? t({ en: 'Checking…', ja: '確かめています…' }) : state === 'running' ? t(RUNNING) : t(label) }}
      </button>
      <p v-if="problem" class="hint">{{ t(problem) }}</p>
      <p v-else-if="state === 'idle' && !reason" class="hint">{{ t({ en: 'The cost is shown first.', ja: '押すと、先に料金を出します。' }) }}</p>
    </template>
    <p v-if="reason" class="error" role="alert">{{ t(reason) }}</p>
  </div>
</template>
