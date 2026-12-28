import { onBeforeUnmount, onMounted, type Ref, ref } from 'vue'

// フッターを除いた中身（ヘッダーと本文）だけで、ページが画面の高さを超えるか。フッターを出すかどうかに使う。
// 超えるかどうかはフッターを除いた高さで決めるので、フッターを出し入れしても答えは変わらず、点滅しない
export function usePageOverflow(footer: Ref<HTMLElement | null>) {
  const overflows = ref(false)
  let observer: ResizeObserver | undefined

  function measure() {
    const page = footer.value?.parentElement
    const content = footer.value?.previousElementSibling
    if (!page || !content) return
    const height = content.getBoundingClientRect().bottom - page.getBoundingClientRect().top
    // 本文を伸ばす基準（#root の min-height: 100vh）と同じ高さで比べる。
    // window.innerHeight は、スマートフォンでアドレスバーが出ている間 100vh より小さい
    const screen = Number.parseFloat(getComputedStyle(page).minHeight)
    // 1px は、割り切れない高さの誤差
    overflows.value = height > screen + 1
  }

  onMounted(() => {
    // 中身の高さが変わったとき（一覧の読み込み、画面の切り替え）と、窓の大きさが変わったときに測り直す
    observer = new ResizeObserver(measure)
    for (const element of footer.value?.parentElement?.children ?? []) {
      if (element !== footer.value) observer.observe(element)
    }
    window.addEventListener('resize', measure)
  })

  onBeforeUnmount(() => {
    observer?.disconnect()
    window.removeEventListener('resize', measure)
  })

  return overflows
}
