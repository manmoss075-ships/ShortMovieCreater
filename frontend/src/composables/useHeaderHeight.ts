import { type Ref, watch } from 'vue'
import { useElementHeight } from './useElementHeight.ts'

// 上に貼り付けたヘッダーの高さを測り、CSS の --header-height に入れる。
// タスクの一覧の貼り付く位置や、スクロール先の位置をヘッダーの下にそろえるのに使う。
// タブが折り返すなどして高さが変われば、そのたびに入れ直す
export function useHeaderHeight(header: Ref<HTMLElement | null>) {
  const height = useElementHeight(header)
  watch(height, (value) => document.documentElement.style.setProperty('--header-height', `${value}px`))
}
