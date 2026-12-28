<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { bandCssOf } from '../modules/layoutPreview.ts'
import type { MovieOrientation } from '../modules/movie.ts'
import { type TextBox, textBlockCss } from '../modules/stageText.ts'
import { contentOf, lookOf, maxLengthOf, type StageText, TEXT_LABELS } from '../modules/textLook.ts'
import type { TextStyles } from '../types/api.ts'

// プレビューに重ねる文字1つ（字幕か、ずっと出す文字）。押す・掴むは press で知らせる。
// editing なら、その場で打ち直せる。打つたびに input、終わったら（Enter・Esc・ほかを押す）done で知らせる
const props = defineProps<{
  text: StageText
  box: TextBox
  orientation: MovieOrientation
  styles: TextStyles
  selected: boolean
  editing: boolean
  // 場所だけを空けて、見せない（場所を決めた相方がある、タイトルとアーティスト名）
  hidden?: boolean
}>()
const emit = defineEmits<{ press: [event: PointerEvent, element: HTMLElement]; input: [text: string]; done: [] }>()

const { t } = useLocale()

const style = computed(() => lookOf(props.text, props.orientation, props.styles))
const band = computed(() => bandCssOf(style.value))
const content = computed(() => contentOf(props.text).trim())

const editor = ref<HTMLElement | null>(null)

// 打っている途中で書き換えると、変換やカーソルの位置が壊れるので、はじめの1回だけ文字を入れる
watch(
  () => props.editing,
  async (on) => {
    if (!on) return
    await nextTick()
    const element = editor.value
    if (!element) return
    element.textContent = contentOf(props.text)
    element.focus()
    moveToEnd(element)
  },
)

function moveToEnd(element: HTMLElement) {
  const range = document.createRange()
  range.selectNodeContents(element)
  range.collapse(false)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function onInput(event: Event) {
  const element = event.currentTarget as HTMLElement
  const max = maxLengthOf(props.text.kind)
  // 改行だけが残っていれば、空とみなす
  const text = element.innerText === '\n' ? '' : element.innerText
  if (text.length > max && !(event as InputEvent).isComposing) {
    element.textContent = text.slice(0, max)
    moveToEnd(element)
  }
  emit('input', text.slice(0, max))
}

// Enter で終わる（下の文字は長い文なので改行する）。Shift+Enter はいつも改行。変換を確定する Enter では終わらない
function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key !== 'Escape' && (event.key !== 'Enter' || event.shiftKey || props.text.kind === 'bottom')) return
  event.preventDefault()
  event.stopPropagation()
  emit('done')
}

function onPointerDown(event: PointerEvent) {
  if (!props.editing) emit('press', event, event.currentTarget as HTMLElement)
}
</script>

<template>
  <p
    :class="['stage-text', { selected, editing, hidden, placeholder: !content && !editing }]"
    :style="textBlockCss(style, box, orientation)"
    :data-text-key="hidden ? undefined : text.key"
    :title="editing ? undefined : t({ en: 'Press to select, press again to rewrite, drag to move', ja: '押すと選び、もう一度押すと打ち直せます。掴むと動きます' })"
    @pointerdown="onPointerDown"
  >
    <span
      v-if="editing"
      ref="editor"
      class="stage-text-editor"
      contenteditable="plaintext-only"
      role="textbox"
      aria-multiline="true"
      :aria-label="t(TEXT_LABELS[text.kind])"
      :style="band"
      @input="onInput"
      @keydown="onKeydown"
      @blur="emit('done')"
    />
    <span v-else :style="band">{{ content || t(TEXT_LABELS[text.kind]) }}</span>
  </p>
</template>
