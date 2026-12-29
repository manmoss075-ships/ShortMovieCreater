<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useMovieEditor } from '../composables/useMovieEditor.ts'
import type { Localized } from '../modules/i18n.ts'
import { joinSeconds, joinShortened, TRANSITION_GROUPS, TRANSITION_LENGTHS, transitionLengthLabel, type VideoClip } from '../modules/movie.ts'
import type { MovieTransition } from '../types/api.ts'
import AppIcon from './AppIcon.vue'

// 場面 previous から next へのつなぎの欄。よく使う4つを先に見せ、残りは「ほかの切り替え」にしまう。
// つなぎは、後ろの場面（next）の transition・transitionSeconds に持つ
const props = defineProps<{ previous: VideoClip; next: VideoClip; label: Localized }>()

const { setTransition, setTransitionSeconds } = useMovieEditor()
const { t } = useLocale()

const MAIN: { value: MovieTransition; label: Localized }[] = [
  { value: 'none', label: { en: 'Straight', ja: 'そのまま' } },
  { value: 'fade', label: { en: 'Soft', ja: 'ふわっと' } },
  { value: 'fade_black', label: { en: 'Through black', ja: '黒をはさむ' } },
  { value: 'slide_left', label: { en: 'Slide', ja: '横に流す' } },
]
const OTHERS = TRANSITION_GROUPS.map((group) => ({
  label: group.label,
  options: group.options.filter((option) => !MAIN.some((main) => main.value === option.value)),
})).filter((group) => group.options.length > 0)
const isOther = computed(() => !MAIN.some((main) => main.value === props.next.transition))

function onOther(event: Event) {
  const { value } = event.target as HTMLSelectElement
  if (value) setTransition(props.next.key, value as MovieTransition)
}

function onSeconds(event: Event) {
  const { value } = event.target as HTMLSelectElement
  setTransitionSeconds(props.next.key, value === '' ? null : Number(value))
}
</script>

<template>
  <div class="side-field">
    <span class="side-label">{{ t(label) }}</span>
    <div class="join-choices" role="group" :aria-label="t(label)">
      <button
        v-for="option in MAIN"
        :key="option.value"
        type="button"
        class="join-choice"
        :aria-pressed="next.transition === option.value"
        @click="setTransition(next.key, option.value)"
      >
        {{ t(option.label) }}
      </button>
    </div>
    <details :open="isOther || next.transitionSeconds !== null">
      <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Other transitions', ja: 'ほかの切り替え' }) }}</summary>
      <div class="side-row">
        <select :value="isOther ? next.transition : ''" :aria-label="t({ en: 'Other transitions', ja: 'ほかの切り替え' })" @change="onOther">
          <option value="">{{ t({ en: 'Choose…', ja: '選ぶ…' }) }}</option>
          <optgroup v-for="group in OTHERS" :key="group.label.en" :label="t(group.label)">
            <option v-for="option in group.options" :key="option.value" :value="option.value">{{ t(option.label) }}</option>
          </optgroup>
        </select>
        <label>
          {{ t({ en: 'Length', ja: '長さ' }) }}
          <select :value="next.transitionSeconds ?? ''" :disabled="next.transition === 'none'" @change="onSeconds">
            <option v-for="length in TRANSITION_LENGTHS" :key="length ?? 'standard'" :value="length ?? ''">{{ t(transitionLengthLabel(length, next.transition)) }}</option>
          </select>
        </label>
      </div>
    </details>
    <p v-if="joinShortened(previous, next)" class="hint">
      {{
        t({
          en: `The scenes are short, so it becomes ${joinSeconds(previous, next)}s (up to half the shorter scene).`,
          ja: `場面が短いので ${joinSeconds(previous, next)}秒になります（短いほうの場面の半分まで）。`,
        })
      }}
    </p>
  </div>
</template>
