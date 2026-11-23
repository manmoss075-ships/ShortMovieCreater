<script setup lang="ts">
import { computed, ref } from 'vue'
import { useYoutubeImport } from '../composables/useYoutubeImport.ts'
import { useYoutubePlayer } from '../composables/useYoutubePlayer.ts'
import { formatLength, formatTime, MAX_IMPORT_SECONDS } from '../modules/youtube.ts'

const { url, info, range, loading, starting, error, notice, importError, runningImports, load, move, submit, reset } =
  useYoutubeImport()

const playerBox = ref<HTMLElement | null>(null)
const videoId = computed(() => info.value?.video_id ?? null)
const player = useYoutubePlayer(playerBox, videoId)

const duration = computed(() => info.value?.duration_seconds ?? 0)

// 位置を、シークバーの左端からの割合（%）にする
function percent(seconds: number): number {
  return duration.value > 0 ? (seconds / duration.value) * 100 : 0
}

// つまみを動かしている間、プレーヤーをその位置に合わせる
function onSlide(handle: 'start' | 'end', event: Event) {
  move(handle, Number((event.target as HTMLInputElement).value))
  player.seek(range.value[handle])
}

// プレーヤーで見つけた位置を、開始または終了にする
function useCurrent(handle: 'start' | 'end') {
  const seconds = player.currentTime()
  if (seconds !== null) move(handle, seconds)
}
</script>

<template>
  <div class="youtube-import">
    <span class="youtube-heading">YouTubeから取り込む</span>

    <!-- 台本のフォームの中にあるので、Enter で台本の送信が走らないようにする -->
    <div v-if="!info" class="youtube-url">
      <input
        v-model="url"
        type="url"
        inputmode="url"
        placeholder="https://www.youtube.com/watch?v=…"
        aria-label="YouTubeの動画のURL"
        @keydown.enter.prevent="load"
      />
      <button type="button" :disabled="loading" @click="load">{{ loading ? '読み込み中…' : '読み込む' }}</button>
    </div>

    <div v-else class="youtube-editor">
      <p class="youtube-title">
        <strong>{{ info.title }}</strong>
        <span v-if="info.channel">{{ info.channel }}・</span>{{ formatTime(info.duration_seconds) }}
        <button type="button" class="link" @click="reset">別の動画にする</button>
      </p>

      <div ref="playerBox" class="youtube-player" />
      <p v-if="player.error.value" class="note">{{ player.error.value }}</p>

      <div class="range-slider">
        <div class="range-track" aria-hidden="true">
          <div
            class="range-fill"
            :style="{ left: `${percent(range.start)}%`, width: `${percent(range.end - range.start)}%` }"
          />
        </div>
        <input
          type="range"
          class="range-start"
          min="0"
          :max="duration"
          step="0.1"
          :value="range.start"
          aria-label="切り出しの開始"
          :aria-valuetext="formatTime(range.start)"
          @input="onSlide('start', $event)"
        />
        <input
          type="range"
          class="range-end"
          min="0"
          :max="duration"
          step="0.1"
          :value="range.end"
          aria-label="切り出しの終了"
          :aria-valuetext="formatTime(range.end)"
          @input="onSlide('end', $event)"
        />
      </div>

      <div class="range-values">
        <span>開始 <strong>{{ formatTime(range.start) }}</strong></span>
        <span>長さ <strong>{{ formatLength(range) }}</strong>（{{ MAX_IMPORT_SECONDS }}秒まで）</span>
        <span>終了 <strong>{{ formatTime(range.end) }}</strong></span>
      </div>

      <div class="range-actions">
        <button type="button" class="plain" :disabled="!player.ready.value" @click="useCurrent('start')">
          今の位置を開始に
        </button>
        <button
          type="button"
          class="plain"
          :disabled="!player.ready.value"
          @click="player.playRange(range.start, range.end)"
        >
          範囲を再生
        </button>
        <button type="button" class="plain" :disabled="!player.ready.value" @click="useCurrent('end')">
          今の位置を終了に
        </button>
      </div>

      <button type="button" :disabled="starting" @click="submit">
        {{ starting ? '依頼中…' : 'この範囲を取り込む' }}
      </button>
    </div>

    <small>
      動画の一部（{{ MAX_IMPORT_SECONDS }}秒まで）を最高画質でダウンロードし、mp4にして参考に追加します。
      <template v-if="runningImports > 0">いま{{ runningImports }}件を取り込み中です。</template>
    </small>

    <p v-if="notice" class="note">{{ notice }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="importError" class="error" role="alert">{{ importError }}</p>
  </div>
</template>
