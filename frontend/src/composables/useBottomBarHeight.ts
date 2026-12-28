import { onBeforeUnmount, ref, watch } from 'vue'
import { useNavigation } from './useNavigation.ts'

// 画面の下に貼り付けてある帯（編集の画面の、再生とタイムラインの欄）
const BARS = '.movie-bottom-panel'

// 画面の下に貼り付いた帯の高さ（px）。帯が無い画面では 0。
// active が true の間だけ測り、画面の切り替え・帯の高さの変化・帯の出入り（本文の高さが変わる）に合わせて測り直す
export function useBottomBarHeight(active: () => boolean) {
  const { tab } = useNavigation()
  const height = ref(0)
  const observed = new Set<Element>()
  const observer = new ResizeObserver(measure)

  function observe(element: Element) {
    if (observed.has(element)) return
    observed.add(element)
    observer.observe(element)
  }

  function measure() {
    const main = document.querySelector('main')
    if (main) observe(main)
    let tallest = 0
    for (const bar of document.querySelectorAll<HTMLElement>(BARS)) {
      observe(bar)
      // 隠してある画面の帯は 0 になる
      tallest = Math.max(tallest, bar.offsetHeight)
    }
    height.value = tallest
  }

  function stop() {
    observer.disconnect()
    observed.clear()
  }

  watch(
    [active, tab],
    ([on]) => {
      stop()
      if (on) measure()
    },
    { flush: 'post' },
  )
  onBeforeUnmount(stop)

  return height
}
