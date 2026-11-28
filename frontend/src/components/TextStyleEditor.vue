<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import type { Localized } from '../modules/i18n.ts'
import {
  DEFAULT_HIGHLIGHT,
  FONT_OPTIONS,
  fontIdOf,
  MAX_TEXT_SIZE,
  MIN_TEXT_SIZE,
  toColorInput,
  withFont,
} from '../modules/layoutStyle.ts'
import type { TextStyle } from '../types/api.ts'

// 1つの文字（タイトル・アーティスト名・下部の文字）の見た目を変える欄
const props = defineProps<{ label: Localized }>()
const { t } = useLocale()
const style = defineModel<TextStyle>({ required: true })

function update(changes: Partial<TextStyle>) {
  style.value = { ...style.value, ...changes }
}

function onBand(event: Event) {
  const on = (event.target as HTMLInputElement).checked
  update({ highlight: on ? DEFAULT_HIGHLIGHT : '' })
}
</script>

<template>
  <fieldset class="style-editor">
    <legend>{{ t(props.label) }}</legend>

    <label>
      {{ t({ en: 'Text size', ja: '文字の大きさ' }) }}
      <input
        class="seconds"
        type="number"
        :min="MIN_TEXT_SIZE"
        :max="MAX_TEXT_SIZE"
        :value="style.size"
        @input="update({ size: Number(($event.target as HTMLInputElement).value) })"
      />
    </label>

    <label>
      {{ t({ en: 'Text color', ja: '文字の色' }) }}
      <input
        type="color"
        :value="toColorInput(style.color)"
        @input="update({ color: ($event.target as HTMLInputElement).value })"
      />
    </label>

    <div class="band">
      <label class="check">
        <input type="checkbox" :checked="style.highlight !== ''" @change="onBand" />
        <span>{{ t({ en: 'Text background (band)', ja: '文字の背景（帯）' }) }}</span>
      </label>
      <input
        v-if="style.highlight !== ''"
        type="color"
        :value="toColorInput(style.highlight)"
        :aria-label="t({ en: `${props.label.en} band color`, ja: `${props.label.ja}の帯の色` })"
        @input="update({ highlight: ($event.target as HTMLInputElement).value })"
      />
    </div>

    <label>
      {{ t({ en: 'Font', ja: 'フォント' }) }}
      <select :value="fontIdOf(style)" @change="style = withFont(style, ($event.target as HTMLSelectElement).value)">
        <option v-for="font in FONT_OPTIONS" :key="font.id" :value="font.id">{{ t(font.label) }}</option>
      </select>
    </label>
  </fieldset>
</template>
