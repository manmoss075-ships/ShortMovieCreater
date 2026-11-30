import { onBeforeUnmount, onMounted, type Ref, ref } from 'vue'

// 要素の高さ（px）を測って持つ。中身が変わって高さが変われば、そのたびに測り直す
export function useElementHeight(element: Ref<HTMLElement | null>) {
  const height = ref(0)
  let observer: ResizeObserver | undefined

  onMounted(() => {
    const target = element.value
    if (!target) return
    observer = new ResizeObserver(() => (height.value = target.offsetHeight))
    observer.observe(target)
  })

  onBeforeUnmount(() => observer?.disconnect())

  return height
}
