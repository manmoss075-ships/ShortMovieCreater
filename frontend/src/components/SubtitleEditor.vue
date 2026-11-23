<script setup lang="ts">
import { MAX_SUBTITLES } from '../modules/subtitles.ts'
import { formatTime } from '../modules/youtube.ts'
import type { Subtitle } from '../types/api.ts'

// 時間指定の字幕の欄。1行ずつ、開始・終了（秒）とテキストを入れる。
// 「今の位置」と「この字幕を再生」は、プレビューの動画があるときだけ使える
defineProps<{ hasVideo: boolean; duration: number | null }>()
const subtitles = defineModel<Subtitle[]>({ required: true })
const emit = defineEmits<{
  add: []
  remove: [index: number]
  useCurrent: [index: number, field: 'start_seconds' | 'end_seconds']
  play: [index: number]
  preview: [index: number]
}>()

function update(index: number, changes: Partial<Subtitle>) {
  subtitles.value = subtitles.value.map((s, i) => (i === index ? { ...s, ...changes } : s))
}

function seconds(event: Event): number {
  return Number((event.target as HTMLInputElement).value)
}
</script>

<template>
  <fieldset class="subtitle-editor">
    <legend>時間指定の字幕（任意）</legend>
    <small>
      「n秒〜n秒にこの文字」を入れると、その時間だけ字幕を出します。上の動画を再生して止め、「今の位置」で時間を入れられます。
      <template v-if="duration !== null">動画の長さは {{ formatTime(duration) }}（{{ duration.toFixed(1) }}秒）です。</template>
    </small>

    <ol v-if="subtitles.length > 0" class="subtitle-rows">
      <li v-for="(subtitle, index) in subtitles" :key="index" class="subtitle-row">
        <span class="subtitle-number">{{ index + 1 }}</span>
        <div class="subtitle-times">
          <label>
            開始（秒）
            <input
              class="seconds"
              type="number"
              min="0"
              step="0.1"
              :value="subtitle.start_seconds"
              @input="update(index, { start_seconds: seconds($event) })"
            />
          </label>
          <button
            type="button"
            class="plain"
            :disabled="!hasVideo"
            @click="emit('useCurrent', index, 'start_seconds')"
          >
            今の位置
          </button>
          <span aria-hidden="true">〜</span>
          <label>
            終了（秒）
            <input
              class="seconds"
              type="number"
              min="0"
              step="0.1"
              :value="subtitle.end_seconds"
              @input="update(index, { end_seconds: seconds($event) })"
            />
          </label>
          <button type="button" class="plain" :disabled="!hasVideo" @click="emit('useCurrent', index, 'end_seconds')">
            今の位置
          </button>
        </div>
        <label class="subtitle-text">
          テキスト
          <textarea
            rows="2"
            maxlength="200"
            :value="subtitle.text"
            placeholder="この時間に出す文字"
            @input="update(index, { text: ($event.target as HTMLTextAreaElement).value })"
          />
        </label>
        <div class="subtitle-actions">
          <button type="button" class="link" :disabled="!hasVideo" @click="emit('play', index)">この字幕の間を再生</button>
          <button type="button" class="link" @click="emit('preview', index)">仕上がりを見る</button>
          <button type="button" class="link danger" @click="emit('remove', index)">削除</button>
        </div>
      </li>
    </ol>

    <button type="button" class="plain" :disabled="subtitles.length >= MAX_SUBTITLES" @click="emit('add')">
      ＋ 字幕を追加
    </button>
  </fieldset>
</template>
