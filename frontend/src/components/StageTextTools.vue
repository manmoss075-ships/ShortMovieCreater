<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import { useSelectedText } from '../composables/useSelectedText.ts'
import { toColorInput } from '../modules/layoutStyle.ts'
import { toggleBand } from '../modules/textLook.ts'

// プレビューで選んだ文字のすぐ上に出す、小さな道具（小さく・大きく・色・帯・消す）
const { text, style, setStyle, step } = useSelectedText()
const { remove, cutHistory } = useMovieEditor()
const { t } = useLocale()

function setColor(event: Event) {
  if (style.value) setStyle({ ...style.value, color: (event.target as HTMLInputElement).value })
}
</script>

<template>
  <div v-if="text && style" class="stage-tools" role="toolbar" :aria-label="t({ en: 'Text tools', ja: '文字の道具' })">
    <button type="button" class="smaller" :aria-label="t({ en: 'Smaller', ja: '小さく' })" :title="t({ en: 'Smaller', ja: '小さく' })" @click="step(-1)">
      {{ t({ en: 'A', ja: '小' }) }}
    </button>
    <button type="button" class="larger" :aria-label="t({ en: 'Larger', ja: '大きく' })" :title="t({ en: 'Larger', ja: '大きく' })" @click="step(1)">
      {{ t({ en: 'A', ja: '大' }) }}
    </button>
    <label :title="t({ en: 'Text color', ja: '文字の色' })">
      <input
        type="color"
        :value="toColorInput(style.color)"
        :aria-label="t({ en: 'Text color', ja: '文字の色' })"
        @input="setColor"
        @change="cutHistory"
      />
    </label>
    <button type="button" :aria-pressed="style.highlight !== ''" @click="setStyle(toggleBand(style))">{{ t({ en: 'Band', ja: '帯' }) }}</button>
    <button type="button" class="danger" @click="remove(text.key)">{{ t({ en: 'Delete', ja: '消す' }) }}</button>
  </div>
</template>
