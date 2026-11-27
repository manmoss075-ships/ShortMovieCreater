import { onBeforeUnmount, onMounted, type Ref } from 'vue'

// 上に貼り付けたヘッダーの高さを測り、CSS の --header-height に入れる。
// タスクの一覧の貼り付く位置や、スクロール先の位置をヘッダーの下にそろえるのに使う。
// タブが折り返すなどして高さが変われば、そのたびに入れ直す
export function useHeaderHeight(header: Ref<HTMLElement | null>) {
  let observer: ResizeObserver | undefined

  onMounted(() => {
    const element = header.value
    if (!element) return
    observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--header-height', `${element.offsetHeight}px`)
    })
    observer.observe(element)
  })

  onBeforeUnmount(() => observer?.disconnect())
}
