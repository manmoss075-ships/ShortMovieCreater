import { ref } from 'vue'
import { hashOf, type Page, parseHash, type Tab } from '../modules/navigation.ts'

// いま開いている画面。URL の「#/assets」などと合わせるので、再読み込みしても同じ画面が開き、
// ブラウザーの「戻る」でも前の画面に戻れる。どの画面からも同じものを見るので、関数の外に1つだけ持つ
const tab = ref<Tab>('projects')
// 編集している作品のID。作品の編集（project）の画面のときだけ使う
const projectId = ref<string | null>(null)

// URL に合わせる。今は無い画面の URL なら、代わりに開いた画面の URL に書き直す（「戻る」の履歴は増やさない）
function followUrl() {
  const { hash } = window.location
  const next = parseHash(hash)
  tab.value = next.tab
  projectId.value = next.projectId
  if (hash !== '' && hash !== hashOf(next)) history.replaceState(null, '', hashOf(next))
}
followUrl()
window.addEventListener('hashchange', followUrl)

function update() {
  const hash = hashOf({ tab: tab.value, projectId: projectId.value })
  if (window.location.hash !== hash) window.location.hash = hash
}

// 画面を切り替える（作品の編集は、どの作品かが要るので goProject で開く）
function go(next: Page) {
  tab.value = next
  update()
}

// 作品を開いて、編集の画面に移る
function goProject(id: string) {
  tab.value = 'project'
  projectId.value = id
  update()
}

export function useNavigation() {
  return { tab, projectId, go, goProject }
}
