<script setup lang="ts">
import { MAX_SUBTITLES } from '../modules/subtitles.ts'
import { formatPreciseTime } from '../modules/youtube.ts'
import type { Subtitle } from '../types/api.ts'

// 時間指定の字幕の欄。1行に「開始」「終了」のボタン・文字・削除を並べる。
// 「開始」「終了」を押すと、プレビューのいまの再生位置がその字幕の時間に入る
const subtitles = defineModel<Subtitle[]>({ required: true })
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
    <legend>時間指定の字幕</legend>
    <small>プレビューを再生して止め、「開始」「終了」を押すと、その位置が入ります。</small>

    <ol v-if="subtitles.length > 0" class="subtitle-rows">
      <li v-for="(subtitle, index) in subtitles" :key="index" class="subtitle-row">
        <button
          type="button"
          class="plain subtitle-time"
          :aria-label="`${index + 1}行目の開始に、いまの再生位置を入れる（いまは ${formatPreciseTime(subtitle.start_seconds)}）`"
          @click="emit('useCurrent', index, 'start_seconds')"
        >
          <small>開始</small>{{ formatPreciseTime(subtitle.start_seconds) }}
        </button>
        <button
          type="button"
          class="plain subtitle-time"
          :aria-label="`${index + 1}行目の終了に、いまの再生位置を入れる（いまは ${formatPreciseTime(subtitle.end_seconds)}）`"
          @click="emit('useCurrent', index, 'end_seconds')"
        >
          <small>終了</small>{{ formatPreciseTime(subtitle.end_seconds) }}
        </button>
        <!-- 改行も入れられるよう、1行の高さの textarea にする -->
        <textarea
          class="subtitle-text"
          rows="1"
          maxlength="200"
          :value="subtitle.text"
          placeholder="この時間に出す文字"
          :aria-label="`${index + 1}行目の字幕の文字`"
          @input="update(index, { text: ($event.target as HTMLTextAreaElement).value })"
        />
        <button
          type="button"
          class="icon-button"
          title="この字幕の間を再生"
          :aria-label="`${index + 1}行目の字幕の間を再生`"
          @click="emit('play', index)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
        </button>
        <button
          type="button"
          class="icon-button danger"
          title="削除"
          :aria-label="`${index + 1}行目の字幕を削除`"
          @click="emit('remove', index)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </li>
    </ol>

    <button type="button" class="plain" :disabled="subtitles.length >= MAX_SUBTITLES" @click="emit('add')">
      ＋ 字幕を追加
    </button>
  </fieldset>
</template>
