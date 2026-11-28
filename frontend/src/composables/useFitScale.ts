import { onBeforeUnmount, ref, watch, type Ref } from 'vue'

// 幅 baseWidth（px）で描いたものを、box の幅いっぱいに縮めて見せるときの倍率。
// box の幅が変われば（画面の大きさを変えたなど）、そのたびに測り直す
export function useFitScale(box: Ref<HTMLElement | null>, baseWidth: number) {
  const scale = ref(0)
  const observer = new ResizeObserver(([entry]) => {
    if (entry) scale.value = entry.contentRect.width / baseWidth
  })

  watch(box, (next, previous) => {
    if (previous) observer.unobserve(previous)
    if (next) observer.observe(next)
  })

  onBeforeUnmount(() => observer.disconnect())

  return scale
}
