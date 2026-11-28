<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useYoutubeImport } from '../composables/useYoutubeImport.ts'
import { useYoutubePlayer } from '../composables/useYoutubePlayer.ts'
import { formatLength, formatPreciseTime, formatTime, MAX_IMPORT_SECONDS, parseTime } from '../modules/youtube.ts'

const { url, info, range, loading, starting, error, load, move, submit, cancel } = useYoutubeImport()

// URL を読み込んで範囲を決めている間は true。使う側は、その間ほかの入口（取り込み済みの一覧など）を隠す
const emit = defineEmits<{ editing: [editing: boolean] }>()
watch(
  () => info.value !== null,
  (editing) => emit('editing', editing),
)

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

// 開始・終了を少しずつずらす（秒）。ずらした位置のコマをプレーヤーで見せる
const NUDGES = [-1, -0.1, 0.1, 1]

function nudge(handle: 'start' | 'end', delta: number) {
  move(handle, range.value[handle] + delta)
  player.seek(range.value[handle])
}

// 時刻を直接入力した。読めなければ元の値に戻す
function onTyped(handle: 'start' | 'end', event: Event) {
  const input = event.target as HTMLInputElement
  const seconds = parseTime(input.value)
  if (seconds !== null) {
    move(handle, seconds)
    player.seek(range.value[handle])
  }
  // 範囲に収めた結果が同じ値だと表示が書き換わらないので、ここで合わせる
  input.value = formatPreciseTime(range.value[handle])
}

function nudgeLabel(delta: number): string {
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta)}秒`
}

// プレーヤーで見つけた位置を、開始または終了にする
function useCurrent(handle: 'start' | 'end') {
  const seconds = player.currentTime()
  if (seconds !== null) move(handle, seconds)
}
</script>

<template>
  <div class="youtube-import">
    <!-- Enter で読み込む（フォームの中に置かれても、そのフォームの送信は走らせない） -->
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
          :aria-valuetext="formatPreciseTime(range.start)"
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
          :aria-valuetext="formatPreciseTime(range.end)"
          @input="onSlide('end', $event)"
        />
      </div>

      <div class="range-values">
        <div v-for="handle in ['start', 'end'] as const" :key="handle" class="range-time">
          <label>
            {{ handle === 'start' ? '開始' : '終了' }}
            <input
              type="text"
              inputmode="decimal"
              :value="formatPreciseTime(range[handle])"
              :aria-label="`切り出しの${handle === 'start' ? '開始' : '終了'}（分:秒.小数）`"
              @change="onTyped(handle, $event)"
              @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
            />
          </label>
          <div class="range-nudges">
            <button
              v-for="delta in NUDGES"
              :key="delta"
              type="button"
              class="plain"
              :aria-label="`${handle === 'start' ? '開始' : '終了'}を${nudgeLabel(delta)}ずらす`"
              @click="nudge(handle, delta)"
            >
              {{ nudgeLabel(delta) }}
            </button>
          </div>
        </div>
      </div>
      <p class="range-length">
        長さ <strong>{{ formatLength(range) }}</strong>（{{ MAX_IMPORT_SECONDS }}秒まで）。時刻は「1:05.3」や「65.3」の形で入力できます。
      </p>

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

      <!-- 動画を間違えたときは、取り込まずに URL を入れる前に戻れる -->
      <div class="import-actions">
        <button type="button" :disabled="starting" @click="submit">
          {{ starting ? '依頼中…' : 'この範囲を取り込む' }}
        </button>
        <button type="button" class="plain" :disabled="starting" @click="cancel">キャンセル</button>
      </div>
    </div>

    <!-- 取り込みの説明は、範囲を決めるときだけ出す（URL を入れる前の画面は、説明を1行にする） -->
    <small v-if="info">
      動画の一部（{{ MAX_IMPORT_SECONDS }}秒まで）を最高画質でダウンロードし、mp4にして素材として保存します。
      取り込みを始めると「Jobs」に移ります。取り込みが終わったら、そのタスクの画面で縦型動画にできます。
    </small>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>
