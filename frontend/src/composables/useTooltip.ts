import { nextTick, onBeforeUnmount, ref, type Ref } from 'vue'
import { placePopup } from '../modules/popup.ts'

// 記号だけのボタンの名前を出すまでの、触れている・フォーカスしている時間（ミリ秒）
const DELAY_MS = 300

// ボタンに触れたまま、またはキーボードでフォーカスしたままにすると、名前を出す。
// ダイアログの上やスクロールの枠の外にも出せるよう、popover（いちばん上の層）に置く。
// タッチでは出さない（押す前に触れている時間が無く、指で隠れるため）
export function useTooltip(owner: Ref<HTMLElement | null>, tip: Ref<HTMLElement | null>) {
  const shown = ref(false)
  let timer: number | undefined
  let hovered = false
  let focused = false

  async function show() {
    shown.value = true
    await nextTick()
    const element = tip.value
    if (!element || !owner.value) return
    element.showPopover?.()
    const { width, height } = element.getBoundingClientRect()
    const at = placePopup(owner.value.getBoundingClientRect(), { width, height }, { width: window.innerWidth, height: window.innerHeight }, { align: 'center' })
    element.style.left = `${at.left}px`
    element.style.top = `${at.top}px`
  }

  function hide() {
    window.clearTimeout(timer)
    shown.value = false
  }

  function update() {
    if (!hovered && !focused) hide()
    else if (!shown.value) {
      window.clearTimeout(timer)
      timer = window.setTimeout(show, DELAY_MS)
    }
  }

  onBeforeUnmount(hide)

  return {
    shown,
    listeners: {
      pointerenter: (event: PointerEvent) => {
        hovered = event.pointerType !== 'touch'
        update()
      },
      pointerleave: () => {
        hovered = false
        update()
      },
      focus: () => {
        focused = owner.value?.matches(':focus-visible') ?? false
        update()
      },
      blur: () => {
        focused = false
        update()
      },
      // 押したら、結果を隠さないように消す。もう一度触れるかフォーカスすると、また出る
      pointerdown: hide,
      click: hide,
      keydown: (event: KeyboardEvent) => {
        if (event.key === 'Escape') hide()
      },
    },
  }
}
