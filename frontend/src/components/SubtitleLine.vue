<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { formatClock, MAX_SUBTITLE_LENGTH, type SubtitleClip } from '../modules/movie.ts'
import { subtitleLines } from '../modules/scenes.ts'
import AppIcon from './AppIcon.vue'

// 左の「流れ」の、字幕1つの行。そのまま打てる。
// Enter で次の字幕へ（next）、行の先頭の Backspace で前の字幕につなぐ（join）、何行かの貼り付けは1行ずつ字幕にする（paste）
const props = defineProps<{
  clip: SubtitleClip
  selected: boolean
  // 段が2つ以上あるときの、段の名前。1つなら null
  trackName: string | null
  overlapping: boolean
  // 読み上げた声が、直す前の文のままか
  differs: boolean
}>()
const emit = defineEmits<{
  pick: []
  input: [text: string]
  next: []
  join: []
  paste: [head: string, lines: string[], tail: string]
  leave: []
}>()

const { t } = useLocale()

const field = ref<HTMLTextAreaElement | null>(null)

// 打てるようにする。caret は、カーソルを置く文字の位置（無ければ終わり）
function focus(caret?: number) {
  const element = field.value
  if (!element) return
  const at = caret ?? element.value.length
  element.focus({ preventScroll: true })
  element.setSelectionRange(at, at)
  element.closest('li')?.scrollIntoView({ block: 'nearest' })
}
defineExpose({ focus })

function onKeydown(event: KeyboardEvent) {
  // 日本語の変換中の Enter・Backspace は、変換のためのもの（229 は、Safari で変換を確定した Enter）
  if (event.isComposing || event.keyCode === 229) return
  const element = event.currentTarget as HTMLTextAreaElement
  if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault()
    // 押しっぱなしや、空のままでは進まない
    if (!event.repeat && element.value.trim() !== '') emit('next')
  } else if (event.key === 'Backspace' && element.selectionStart === 0 && element.selectionEnd === 0) {
    if (event.repeat) return
    event.preventDefault()
    emit('join')
  } else if (event.key === 'Escape') {
    event.preventDefault()
    element.blur()
  }
}

function onPaste(event: ClipboardEvent) {
  const lines = subtitleLines(event.clipboardData?.getData('text/plain') ?? '')
  if (lines.length < 2) return
  event.preventDefault()
  const { value, selectionStart, selectionEnd } = event.currentTarget as HTMLTextAreaElement
  emit('paste', value.slice(0, selectionStart), lines, value.slice(selectionEnd))
}

// 行の時刻などを押しても打てるようにする
function onRowDown(event: PointerEvent) {
  if (event.button !== 0 || event.target === field.value) return
  event.preventDefault()
}
</script>

<template>
  <li :class="['subtitle-line', { selected, overlapping }]" @pointerdown="onRowDown" @mousedown="$event.target !== field && $event.preventDefault()" @click="$event.target !== field && focus()">
    <time :title="overlapping ? t({ en: 'Overlaps another subtitle', ja: 'ほかの字幕と時間が重なっています' }) : undefined"><AppIcon v-if="overlapping" name="triangle-alert" :size="16" />{{ formatClock(clip.at) }}</time>
    <textarea
      ref="field"
      rows="1"
      :value="clip.text"
      :maxlength="MAX_SUBTITLE_LENGTH"
      :placeholder="t({ en: 'Write a subtitle…', ja: '字幕を書く…' })"
      :aria-label="t({ en: `Subtitle at ${formatClock(clip.at)}`, ja: `${formatClock(clip.at)} の字幕` })"
      enterkeyhint="next"
      autocomplete="off"
      @focus="emit('pick')"
      @input="emit('input', ($event.currentTarget as HTMLTextAreaElement).value)"
      @keydown="onKeydown"
      @paste="onPaste"
      @blur="emit('leave')"
    />
    <small v-if="trackName !== null">{{ trackName }}</small>
    <small v-if="differs" class="voice-note">{{ t({ en: 'The voice and the text differ', ja: '声と文字が違います' }) }}</small>
  </li>
</template>
