<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useEditorPanels } from '../composables/useEditorPanels.ts'
import { useLayoutInfo } from '../composables/useLayoutInfo.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useSelectedText } from '../composables/useSelectedText.ts'
import { FONT_OPTIONS, fontIdOf, toColorInput, withFont } from '../modules/layoutStyle.ts'
import { MAX_MOVIE_SECONDS, MIN_CLIP_SECONDS, snap, trackNameOf } from '../modules/movie.ts'
import { bandCssOf, textCssOf } from '../modules/layoutPreview.ts'
import { contentOf, hasLook, maxLengthOf, mediumSize, sizeLimits, TEXT_LABELS, TEXT_LOOKS, TEXT_SIZES, clampSize, toggleBand, withBandColor, withLook } from '../modules/textLook.ts'
import AppIcon from './AppIcon.vue'
import SpeechAi from './SpeechAi.vue'
import SubtitleTrackFields from './SubtitleTrackFields.vue'

// 選んだ文字（字幕か、ずっと出す文字）の設定
const emit = defineEmits<{ removeTrack: [id: string] }>()

const { orientation, subtitleTracks, applyLookToTrack, usePlaceForTrack, updateSubtitleTrack, remove, cutHistory } = useMovieEditor()
const { text, style, change, setStyle, setSize } = useSelectedText()
const { info } = useLayoutInfo()
const { textFocusKey } = useEditorPanels()
const { t } = useLocale()

const subtitle = computed(() => (text.value?.kind === 'subtitle' ? text.value : null))
const manyTracks = computed(() => subtitleTracks.value.length > 1)
const position = computed(() => (text.value?.kind === 'subtitle' ? text.value.subtitle.position : (text.value?.fixed.position ?? null)))
const ownStyle = computed(() => (text.value?.kind === 'subtitle' ? text.value.subtitle.style : (text.value?.fixed.style ?? null)))

// 字幕を入れた・ダブルクリックしたときなどに、文字の欄に移る
const field = ref<HTMLTextAreaElement | null>(null)
watch(
  [textFocusKey, () => text.value?.key],
  async ([wanted, key]) => {
    if (wanted === null || wanted !== key) return
    textFocusKey.value = null
    await nextTick()
    field.value?.focus()
  },
  { immediate: true, flush: 'post' },
)

function numberOf(event: Event): number {
  return Number((event.target as HTMLInputElement).value)
}

function setTime(changes: { at?: number; seconds?: number }) {
  const clip = subtitle.value?.subtitle
  if (!clip) return
  const seconds = snap(Math.min(Math.max(changes.seconds ?? clip.seconds, MIN_CLIP_SECONDS), MAX_MOVIE_SECONDS))
  const at = snap(Math.min(Math.max(changes.at ?? clip.at, 0), MAX_MOVIE_SECONDS - seconds))
  change({ at, seconds })
}

const medium = computed(() => {
  const kind = text.value?.kind
  return kind && info.value ? mediumSize(kind, orientation.value, info.value.styles) : null
})

function sizeOf(scale: number): number {
  return text.value && medium.value !== null ? clampSize(text.value.kind, medium.value * scale) : 0
}

const sampleSize = 20
const samples = computed(() => {
  const now = style.value
  if (!now) return []
  return TEXT_LOOKS.map(({ id, label, look }) => {
    const next = withLook(now, look)
    const small = { ...next, size: sampleSize }
    return { id, label, next, on: hasLook(now, look), css: { ...textCssOf(small, 1.3, 0), width: 'auto' }, band: bandCssOf(small) }
  })
})

function setBandColor(event: Event) {
  if (style.value) setStyle(withBandColor(style.value, (event.target as HTMLInputElement).value))
}

const applyLabel = computed(() => {
  const track = subtitle.value?.track
  if (!track || !manyTracks.value) return t({ en: 'Use this look for all subtitles', ja: 'この見た目を字幕すべてに使う' })
  const name = t(trackNameOf(track))
  return t({ en: `Use this look for all subtitles in "${name}"`, ja: `この見た目を、段「${name}」の字幕すべてに使う` })
})
</script>

<template>
  <template v-if="text">
    <h2>{{ t(TEXT_LABELS[text.kind]) }}</h2>
    <label class="side-field">
      <span class="side-label">{{ t({ en: 'Text', ja: '文字' }) }}</span>
      <textarea
        ref="field"
        :key="text.key"
        rows="2"
        :maxlength="maxLengthOf(text.kind)"
        :value="contentOf(text)"
        :placeholder="t({ en: 'Type here (Enter for a new line)', ja: 'ここに入力（Enter で改行）' })"
        @input="change({ text: ($event.target as HTMLTextAreaElement).value })"
      />
    </label>

    <div v-if="subtitle" class="side-field">
      <span class="side-label">{{ t({ en: 'When it shows', ja: '出る時間' }) }}</span>
      <div class="side-row side-time">
        <input type="number" min="0" step="0.1" :value="subtitle.subtitle.at" :aria-label="t({ en: 'From (s)', ja: '何秒目から' })" @change="setTime({ at: numberOf($event) })" />
        <span>{{ t({ en: 's, for', ja: '秒から' }) }}</span>
        <input type="number" :min="MIN_CLIP_SECONDS" step="0.1" :value="subtitle.subtitle.seconds" :aria-label="t({ en: 'Length (s)', ja: '長さ（秒）' })" @change="setTime({ seconds: numberOf($event) })" />
        <span>{{ t({ en: 's', ja: '秒間' }) }}</span>
      </div>
    </div>

    <template v-if="style">
      <div class="side-field">
        <span class="side-label">{{ t({ en: 'Size', ja: '大きさ' }) }}</span>
        <div class="segments" role="group" :aria-label="t({ en: 'Size', ja: '大きさ' })">
          <button v-for="size in TEXT_SIZES" :key="size.id" type="button" :aria-pressed="style.size === sizeOf(size.scale)" @click="setSize(sizeOf(size.scale))">
            {{ t(size.label) }}
          </button>
        </div>
      </div>

      <div class="side-field">
        <span class="side-label">{{ t({ en: 'Look', ja: '見た目' }) }}</span>
        <div class="look-samples" role="group" :aria-label="t({ en: 'Look', ja: '見た目' })">
          <button v-for="sample in samples" :key="sample.id" type="button" :aria-pressed="sample.on" :aria-label="t(sample.label)" :title="t(sample.label)" @click="setStyle(sample.next)">
            <span :style="sample.css"><span :style="sample.band">{{ t({ en: 'Text', ja: '文字' }) }}</span></span>
          </button>
        </div>
        <details>
          <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Set the color and font in detail', ja: '色や書体を細かく決める' }) }}</summary>
          <div class="side-grid">
            <label>
              {{ t({ en: 'Text size', ja: '文字の大きさ' }) }}
              <input type="number" step="1" :min="sizeLimits(text.kind).min" :max="sizeLimits(text.kind).max" :value="style.size" @change="setSize(numberOf($event))" />
            </label>
            <label>
              {{ t({ en: 'Font', ja: '書体' }) }}
              <select :value="fontIdOf(style)" @change="setStyle(withFont(style, ($event.target as HTMLSelectElement).value))">
                <option v-for="font in FONT_OPTIONS" :key="font.id" :value="font.id">{{ t(font.label) }}</option>
              </select>
            </label>
            <label>
              {{ t({ en: 'Text color', ja: '文字の色' }) }}
              <input type="color" :value="toColorInput(style.color)" @input="setStyle({ ...style, color: ($event.target as HTMLInputElement).value })" @change="cutHistory" />
            </label>
            <label v-if="style.highlight !== ''">
              {{ t({ en: 'Band color', ja: '帯の色' }) }}
              <input type="color" :value="toColorInput(style.highlight)" @input="setBandColor" @change="cutHistory" />
            </label>
          </div>
          <label class="side-check">
            <input type="checkbox" :checked="style.highlight !== ''" @change="setStyle(toggleBand(style))" />
            {{ t({ en: 'Band behind the text', ja: '文字の後ろの帯' }) }}
          </label>
          <label class="side-check">
            <input type="checkbox" :checked="style.shadow === true" @change="setStyle({ ...style, shadow: ($event.target as HTMLInputElement).checked })" />
            {{ t({ en: 'Shadow around the text', ja: '文字の周りの影' }) }}
          </label>
          <button v-if="ownStyle" type="button" class="button-quiet" @click="setStyle(null)">
            {{ subtitle && manyTracks ? t({ en: "Back to the track's look", ja: '段の見た目に戻す' }) : t({ en: 'Back to the default look', ja: 'はじめの見た目に戻す' }) }}
          </button>
        </details>
      </div>
      <button v-if="subtitle" type="button" class="button wide" @click="applyLookToTrack(subtitle.subtitle, style)">{{ applyLabel }}</button>
    </template>

    <template v-if="subtitle">
      <template v-if="position">
        <button type="button" class="button wide" @click="usePlaceForTrack(subtitle.subtitle)">
          {{ manyTracks ? t({ en: 'Use this place for the whole track', ja: 'この場所を段全体に使う' }) : t({ en: 'Use this place for all subtitles', ja: 'この場所を字幕すべてに使う' }) }}
        </button>
        <button type="button" class="button-quiet" @click="change({ position: null })">
          {{ manyTracks ? t({ en: "Back to the track's place", ja: '段の場所に戻す' }) : t({ en: 'Back to the usual place', ja: 'いつもの場所に戻す' }) }}
        </button>
      </template>
      <label v-if="manyTracks" class="side-field">
        <span class="side-label">{{ t({ en: 'Track', ja: '段' }) }}</span>
        <select :value="subtitle.track.id" @change="change({ track: ($event.target as HTMLSelectElement).value })">
          <option v-for="track in subtitleTracks" :key="track.id" :value="track.id">{{ t(trackNameOf(track)) }}</option>
        </select>
      </label>
      <details>
        <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Track settings', ja: '段の設定' }) }}</summary>
        <SubtitleTrackFields
          :track="subtitle.track"
          :name="t(trackNameOf(subtitle.track))"
          :orientation="orientation"
          :removable="manyTracks"
          @update="updateSubtitleTrack"
          @remove="emit('removeTrack', subtitle.track.id)"
        />
      </details>
    </template>
    <button v-else-if="position" type="button" class="button-quiet" @click="change({ position: null })">{{ t({ en: 'Back to the usual place', ja: '決まった場所に戻す' }) }}</button>

    <div class="side-actions">
      <button type="button" class="button danger" @click="remove(text.key)">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
    </div>
    <div v-if="subtitle && contentOf(text).trim() !== ''" :key="text.key" class="side-ai"><SpeechAi :targets="[subtitle.subtitle]" /></div>
  </template>
</template>
