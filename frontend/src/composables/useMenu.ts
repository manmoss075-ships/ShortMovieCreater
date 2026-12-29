import { nextTick, onBeforeUnmount, onMounted, type Ref } from 'vue'
import { nextMenuIndex, placePopup } from '../modules/popup.ts'

// メニューの置き場所と、キーボードの操作。開いている間だけ使う（閉じるときは部品ごと外す）。
// 開くと最初の項目に移り、↑↓・Home・End で動く。項目に書いたキー（S など）でも選べる。
// Esc・Tab・外を押すと閉じ、開く前にいたところへフォーカスを戻す
export function useMenu(menu: Ref<HTMLElement | null>, target: { anchor: () => HTMLElement | null; point: () => { x: number; y: number } | null; align: 'start' | 'end' }, close: () => void) {
  const before = document.activeElement
  let resized: ResizeObserver | null = null

  function items(): HTMLElement[] {
    return [...(menu.value?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])]
  }

  function place() {
    const element = menu.value
    if (!element) return
    const point = target.point()
    const anchor = point ? { left: point.x, top: point.y, width: 0, height: 0 } : target.anchor()?.getBoundingClientRect()
    if (!anchor) return
    const size = { width: element.offsetWidth, height: element.scrollHeight }
    const at = placePopup(anchor, size, { width: window.innerWidth, height: window.innerHeight }, { align: target.align, overlap: point !== null })
    element.style.left = `${at.left}px`
    element.style.top = `${at.top}px`
    element.style.maxHeight = `${at.maxHeight}px`
  }

  // 後ろのページがスクロールしたら、ボタンに付いていく。メニューの中のスクロールでは動かさない
  function onScroll(event: Event) {
    if (event.target !== menu.value) place()
  }

  function onOutside(event: PointerEvent) {
    const node = event.target as Node
    if (!menu.value?.contains(node) && !target.anchor()?.contains(node)) close()
  }

  // Esc は、選ぶのをやめるなどの画面のキーより先に受け取る
  function onEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }

  // メニューにいる間は、画面のキー（←→・スペースなど）を効かせない。⌘・Ctrl との組み合わせだけは通す
  function onKeydown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey) return
    event.stopPropagation()
    if (event.key === 'Tab') {
      close()
      return
    }
    const list = items()
    const next = nextMenuIndex(event.key, list.indexOf(document.activeElement as HTMLElement), list.length)
    if (next !== null) {
      event.preventDefault()
      list[next]?.focus()
      return
    }
    // Mac の delete は Backspace として届く
    const key = event.key === 'Backspace' ? 'delete' : event.key.toLowerCase()
    const chosen = list.find((item) => item.getAttribute('aria-keyshortcuts')?.toLowerCase() === key)
    if (!chosen || event.altKey) return
    event.preventDefault()
    chosen.click()
  }

  onMounted(async () => {
    menu.value?.showPopover?.()
    await nextTick()
    place()
    items()[0]?.focus({ preventScroll: true })
    // 中の項目が増えたとき（切り替えの一覧を開いたとき）も、画面に収め直す
    resized = new ResizeObserver(place)
    if (menu.value) resized.observe(menu.value)
    window.addEventListener('pointerdown', onOutside, true)
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', place)
  })
  onBeforeUnmount(() => {
    resized?.disconnect()
    window.removeEventListener('pointerdown', onOutside, true)
    window.removeEventListener('keydown', onEscape, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', place)
    // 選んだ操作がほかへフォーカスを移していれば、そのままにする
    if (menu.value?.contains(document.activeElement) && before instanceof HTMLElement) before.focus({ preventScroll: true })
  })

  return { onKeydown }
}
