import { ref } from 'vue'
import { hashOf, tabFromHash, type Tab } from '../modules/navigation.ts'

// いま開いているタブ。URL の「#/tasks」などと合わせるので、再読み込みしても同じタブが開き、
// ブラウザーの「戻る」でも前のタブに戻れる。どの画面からも同じものを見るので、関数の外に1つだけ持つ
const tab = ref<Tab>(tabFromHash(window.location.hash))

window.addEventListener('hashchange', () => {
  tab.value = tabFromHash(window.location.hash)
})

function go(next: Tab) {
  tab.value = next
  if (window.location.hash !== hashOf(next)) window.location.hash = hashOf(next)
}

// タブの切り替え
export function useNavigation() {
  return { tab, go }
}
