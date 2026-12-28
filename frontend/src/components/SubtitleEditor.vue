<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { MAX_SUBTITLES } from '../modules/subtitles.ts'
import { formatPreciseTime } from '../modules/youtube.ts'
import type { Subtitle } from '../types/api.ts'

// 時間指定の字幕の欄。1行に「開始」「終了」のボタン・文字・削除を並べる。
// 「開始」「終了」を押すと、プレビューのいまの再生位置がその字幕の時間に入る
const subtitles = defineModel<Subtitle[]>({ required: true })
const { t } = useLocale()
const emit = defineEmits<{
  add: []
  remove: [index: number]
  useCurrent: [index: number, field: 'start_seconds' | 'end_seconds']
  play: [index: number]
}>()

function update(index: number, changes: Partial<Subtitle>) {
  subtitles.value = subtitles.value.map((s, i) => (i === index ? { ...s, ...changes } : s))
}
</script>

<template>
  <fieldset class="subtitle-editor">
    <legend>{{ t({ en: 'Timed subtitles', ja: '時間指定の字幕' }) }}</legend>
    <small>{{
      t({
        en: 'Play the preview, pause it, then press "Start" or "End" to use that position.',
        ja: 'プレビューを再生して止め、「開始」「終了」を押すと、その位置が入ります。',
      })
    }}</small>

    <ol v-if="subtitles.length > 0" class="subtitle-rows">
      <li v-for="(subtitle, index) in subtitles" :key="index" class="subtitle-row">
        <button
          type="button"
          class="plain subtitle-time"
          :aria-label="
            t({
              en: `Set row ${index + 1}'s start to the current position (now ${formatPreciseTime(subtitle.start_seconds)})`,
              ja: `${index + 1}行目の開始に、いまの再生位置を入れる（いまは ${formatPreciseTime(subtitle.start_seconds)}）`,
            })
          "
          @click="emit('useCurrent', index, 'start_seconds')"
        >
          <small>{{ t({ en: 'Start', ja: '開始' }) }}</small>{{ formatPreciseTime(subtitle.start_seconds) }}
        </button>
        <button
          type="button"
          class="plain subtitle-time"
          :aria-label="
            t({
              en: `Set row ${index + 1}'s end to the current position (now ${formatPreciseTime(subtitle.end_seconds)})`,
              ja: `${index + 1}行目の終了に、いまの再生位置を入れる（いまは ${formatPreciseTime(subtitle.end_seconds)}）`,
            })
          "
          @click="emit('useCurrent', index, 'end_seconds')"
        >
          <small>{{ t({ en: 'End', ja: '終了' }) }}</small>{{ formatPreciseTime(subtitle.end_seconds) }}
        </button>
        <!-- 改行も入れられるよう、1行の高さの textarea にする -->
        <textarea
          class="subtitle-text"
          rows="1"
          maxlength="200"
          :value="subtitle.text"
          :placeholder="t({ en: 'Text to show at this time', ja: 'この時間に出す文字' })"
          :aria-label="t({ en: `Subtitle text for row ${index + 1}`, ja: `${index + 1}行目の字幕の文字` })"
          @input="update(index, { text: ($event.target as HTMLTextAreaElement).value })"
        />
        <button
          type="button"
          class="icon-button"
          :title="t({ en: 'Play this subtitle', ja: 'この字幕の間を再生' })"
          :aria-label="t({ en: `Play the subtitle in row ${index + 1}`, ja: `${index + 1}行目の字幕の間を再生` })"
          @click="emit('play', index)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
        </button>
        <button
          type="button"
          class="icon-button danger"
          :title="t({ en: 'Delete', ja: '削除' })"
          :aria-label="t({ en: `Delete the subtitle in row ${index + 1}`, ja: `${index + 1}行目の字幕を削除` })"
          @click="emit('remove', index)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </li>
    </ol>

    <button type="button" class="plain" :disabled="subtitles.length >= MAX_SUBTITLES" @click="emit('add')">
      {{ t({ en: '+ Add subtitle', ja: '＋ 字幕を追加' }) }}
    </button>
  </fieldset>
</template>
