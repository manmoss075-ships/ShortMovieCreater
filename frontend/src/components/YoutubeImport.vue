<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useYoutubeImport } from '../composables/useYoutubeImport.ts'
import { useYoutubePlayer } from '../composables/useYoutubePlayer.ts'
import { formatLength, formatPreciseTime, formatTime, MAX_IMPORT_SECONDS, parseTime } from '../modules/youtube.ts'
import type { YoutubeImportJob } from '../types/api.ts'

// toProject なら、タスクの画面には移らず、始まったタスクを started で渡す（取り込み終わったら、使う側が作品にする）。
// toScene も同じで、使う側が、開いている作品の場面にする
const props = defineProps<{ toProject?: boolean; toScene?: boolean }>()
// editing は、URL を読み込んで範囲を決めている間は true。使う側は、その間ほかの入口（取り込み済みの一覧など）を隠す
const emit = defineEmits<{ editing: [editing: boolean]; started: [job: YoutubeImportJob] }>()

const { url, info, range, loading, starting, error, load, move, submit, cancel } = useYoutubeImport(
  props.toProject || props.toScene ? (job) => emit('started', job) : undefined,
)
const { t, locale } = useLocale()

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
  const amount = `${delta > 0 ? '+' : '−'}${Math.abs(delta)}`
  return t({ en: `${amount}s`, ja: `${amount}秒` })
}

// 開始・終了の名前
function handleLabel(handle: 'start' | 'end'): string {
  return handle === 'start' ? t({ en: 'Start', ja: '開始' }) : t({ en: 'End', ja: '終了' })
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
        :aria-label="t({ en: 'YouTube video URL', ja: 'YouTubeの動画のURL' })"
        @keydown.enter.prevent="load"
      />
      <button type="button" :disabled="loading" @click="load">{{
        loading ? t({ en: 'Loading…', ja: '読み込み中…' }) : t({ en: 'Load', ja: '読み込む' })
      }}</button>
    </div>

    <div v-else class="youtube-editor">
      <p class="youtube-title">
        <strong>{{ info.title }}</strong>
        <span v-if="info.channel">{{ info.channel }}{{ t({ en: ' · ', ja: '・' }) }}</span>{{ formatTime(info.duration_seconds) }}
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
          :aria-label="t({ en: 'Clip start', ja: '切り出しの開始' })"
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
          :aria-label="t({ en: 'Clip end', ja: '切り出しの終了' })"
          :aria-valuetext="formatPreciseTime(range.end)"
          @input="onSlide('end', $event)"
        />
      </div>

      <div class="range-values">
        <div v-for="handle in ['start', 'end'] as const" :key="handle" class="range-time">
          <label>
            {{ handleLabel(handle) }}
            <input
              type="text"
              inputmode="decimal"
              :value="formatPreciseTime(range[handle])"
              :aria-label="
                t({
                  en: `Clip ${handle} (min:sec.decimal)`,
                  ja: `切り出しの${handleLabel(handle)}（分:秒.小数）`,
                })
              "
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
              :aria-label="
                t({
                  en: `Move the ${handle} by ${nudgeLabel(delta)}`,
                  ja: `${handleLabel(handle)}を${nudgeLabel(delta)}ずらす`,
                })
              "
              @click="nudge(handle, delta)"
            >
              {{ nudgeLabel(delta) }}
            </button>
          </div>
        </div>
      </div>
      <p class="range-length">
        <template v-if="locale === 'en'">
          Length <strong>{{ t(formatLength(range)) }}</strong> (up to {{ MAX_IMPORT_SECONDS }} seconds). Enter times
          like "1:05.3" or "65.3".
        </template>
        <template v-else>
          長さ <strong>{{ t(formatLength(range)) }}</strong>（{{ MAX_IMPORT_SECONDS }}秒まで）。時刻は「1:05.3」や「65.3」の形で入力できます。
        </template>
      </p>

      <div class="range-actions">
        <button type="button" class="plain" :disabled="!player.ready.value" @click="useCurrent('start')">
          {{ t({ en: 'Set current position as start', ja: '今の位置を開始に' }) }}
        </button>
        <button
          type="button"
          class="plain"
          :disabled="!player.ready.value"
          @click="player.playRange(range.start, range.end)"
        >
          {{ t({ en: 'Play range', ja: '範囲を再生' }) }}
        </button>
        <button type="button" class="plain" :disabled="!player.ready.value" @click="useCurrent('end')">
          {{ t({ en: 'Set current position as end', ja: '今の位置を終了に' }) }}
        </button>
      </div>

      <!-- 動画を間違えたときは、取り込まずに URL を入れる前に戻れる -->
      <div class="import-actions">
        <button type="button" :disabled="starting" @click="submit">
          {{ starting ? t({ en: 'Requesting…', ja: '依頼中…' }) : t({ en: 'Import this range', ja: 'この範囲を取り込む' }) }}
        </button>
        <button type="button" class="plain" :disabled="starting" @click="cancel">{{ t({ en: 'Cancel', ja: 'キャンセル' }) }}</button>
      </div>
    </div>

    <!-- 取り込みの説明は、範囲を決めるときだけ出す（URL を入れる前の画面は、説明を1行にする） -->
    <small v-if="info">
      <template v-if="toProject">
        {{
          t({
            en: `Downloads part of the video (up to ${MAX_IMPORT_SECONDS} seconds) in the best quality. It shows as "Importing" in the list and becomes a project when it finishes.`,
            ja: `動画の一部（${MAX_IMPORT_SECONDS}秒まで）を最高画質でダウンロードします。取り込んでいる間は、一覧に「取り込み中」と出ます。終わると作品になります。`,
          })
        }}
      </template>
      <template v-else-if="toScene">
        {{
          t({
            en: `Downloads part of the video (up to ${MAX_IMPORT_SECONDS} seconds) in the best quality. It is added as a scene when it finishes.`,
            ja: `動画の一部（${MAX_IMPORT_SECONDS}秒まで）を最高画質でダウンロードします。終わると、場面に足します。`,
          })
        }}
      </template>
      <template v-else-if="locale === 'en'">
        Downloads part of the video (up to {{ MAX_IMPORT_SECONDS }} seconds) in the best quality and saves it as an mp4
        asset. Once the import starts you'll be taken to "Jobs". When it finishes, you can make a vertical video from
        that task's page.
      </template>
      <template v-else>
        動画の一部（{{ MAX_IMPORT_SECONDS }}秒まで）を最高画質でダウンロードし、mp4にして素材として保存します。
        取り込みを始めると「Jobs」に移ります。取り込みが終わったら、そのタスクの画面で縦型動画にできます。
      </template>
    </small>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>
