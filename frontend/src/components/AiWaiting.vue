<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useProjectAi } from '../composables/useProjectAi.ts'
import type { Localized } from '../modules/i18n.ts'
import { formatElapsed } from '../modules/job.ts'
import type { AiWait } from '../modules/projectAi.ts'

// AIに頼んで待っている間に出す、進み具合
const props = defineProps<{ wait: AiWait; label: Localized }>()

const { stopWaiting } = useProjectAi()
const { t } = useLocale()

const now = ref(Date.now())
const timer = setInterval(() => (now.value = Date.now()), 1000)
onBeforeUnmount(() => clearInterval(timer))

function elapsed(): Localized {
  return formatElapsed(Math.max(0, Math.round((now.value - Date.parse(props.wait.at)) / 1000)))
}

function onStop() {
  const question = t({
    en: 'Stop waiting? The request cannot be taken back, so it still costs money. What it makes is kept, but not put into this project.',
    ja: '待つのをやめますか？ 頼んだことは取り消せないので、料金はかかります。できたものは残りますが、この作品には入りません。',
  })
  if (window.confirm(question)) stopWaiting(props.wait.ticket)
}
</script>

<template>
  <div class="ai-waiting">
    <strong role="status">{{ t(label) }}</strong>
    <div class="progress" role="progressbar" :aria-label="t(label)" />
    <p class="hint">
      {{ t({ en: `${elapsed().en} elapsed. You can keep editing, or close this page.`, ja: `${elapsed().ja}経過。このまま編集を続けても、画面を閉じても大丈夫です。` }) }}
    </p>
    <button type="button" class="button-quiet" @click="onStop">{{ t({ en: 'Stop waiting', ja: '待つのをやめる' }) }}</button>
  </div>
</template>
