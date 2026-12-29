<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import {
  captionSize,
  captionSizeOf,
  type CaptionStyle,
  DEFAULT_CAPTION_BAND,
  MAX_CAPTION_SIZE,
  MAX_SUBTITLE_TRACK_NAME,
  MIN_CAPTION_SIZE,
  type MovieOrientation,
  type SubtitleTrack,
} from '../modules/movie.ts'

// 字幕の段1つの、名前・見た目・置く場所の欄。その段のすべての字幕に効く
const props = defineProps<{
  track: SubtitleTrack
  // 画面に出している段の名前（名前が空なら、決まった呼び名）
  name: string
  orientation: MovieOrientation
  // 段を消せるか（最後の1段は消せない）
  removable: boolean
}>()
const emit = defineEmits<{ update: [track: SubtitleTrack]; remove: [] }>()

const { t } = useLocale()

function updateLook(changes: Partial<CaptionStyle>) {
  emit('update', { ...props.track, look: { ...props.track.look, ...changes } })
}

// 文字の大きさ。空にすると、向きごとの既定に戻す
function setSize(event: Event) {
  const input = event.target as HTMLInputElement
  const size = captionSizeOf(input.valueAsNumber)
  updateLook({ size })
  // 直した値が前と同じだと欄が書き換わらないので、使う大きさを入れ直す
  input.value = String(captionSize({ ...props.track.look, size }, props.orientation))
}
</script>

<template>
  <fieldset class="movie-caption-style">
    <legend>{{ t({ en: `Track "${name}" (applies to all its subtitles)`, ja: `段「${name}」の設定（この段のすべての字幕に効きます）` }) }}</legend>
    <label>
      {{ t({ en: 'Track name', ja: '段の名前' }) }}
      <input
        type="text"
        :maxlength="MAX_SUBTITLE_TRACK_NAME"
        :value="track.name"
        :placeholder="name"
        @input="emit('update', { ...track, name: ($event.target as HTMLInputElement).value })"
      />
    </label>
    <label>
      {{ t({ en: 'Text size', ja: '文字の大きさ' }) }}
      <input type="number" :min="MIN_CAPTION_SIZE" :max="MAX_CAPTION_SIZE" step="1" :value="captionSize(track.look, orientation)" @change="setSize" />
    </label>
    <label>
      {{ t({ en: 'Text color', ja: '文字の色' }) }}
      <input type="color" :value="track.look.color" @input="updateLook({ color: ($event.target as HTMLInputElement).value })" />
    </label>
    <div class="band">
      <label class="check">
        <input
          type="checkbox"
          :checked="track.look.band !== null"
          @change="updateLook({ band: ($event.target as HTMLInputElement).checked ? DEFAULT_CAPTION_BAND : null })"
        />
        <span>{{ t({ en: 'Text background (band)', ja: '文字の背景（帯）' }) }}</span>
      </label>
      <input
        v-if="track.look.band !== null"
        type="color"
        :value="track.look.band"
        :aria-label="t({ en: 'Band color', ja: '帯の色' })"
        @input="updateLook({ band: ($event.target as HTMLInputElement).value })"
      />
    </div>
    <button type="button" class="button" :disabled="!track.position" @click="emit('update', { ...track, position: null })">
      {{ t({ en: 'Place at the bottom', ja: '下寄りに置く' }) }}
    </button>
    <button v-if="removable" type="button" class="button danger" @click="emit('remove')">
      {{ t({ en: 'Delete this track', ja: 'この段を削除' }) }}
    </button>
  </fieldset>
</template>
