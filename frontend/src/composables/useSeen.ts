import { onBeforeUnmount, onMounted, type Ref, ref } from 'vue'

// 画面に近づいてから読み込む余裕（px）
const MARGIN = '200px'

// 要素が一度でも画面に見えたか（すぐ近くまで来たときも含む）。たくさん並べた動画を、見えたものから読み込むのに使う。
// 隠してある画面（v-show）や、横にスクロールしないと見えない場所にあるうちは false のまま
export function useSeen(element: Ref<HTMLElement | null>): Ref<boolean> {
  const seen = ref(false)
  let observer: IntersectionObserver | undefined

  onMounted(() => {
    if (!element.value) return
    observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        seen.value = true
        observer?.disconnect()
      },
      { rootMargin: MARGIN },
    )
    observer.observe(element.value)
  })

  onBeforeUnmount(() => observer?.disconnect())

  return seen
}
