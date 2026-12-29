import { ref } from 'vue'
import { hashOf, type Location, type Page, parseHash, type Tab } from '../modules/navigation.ts'
import { useScrollMemory } from './useScrollMemory.ts'

// いま開いている画面。URL の「#/assets」などと合わせるので、再読み込みしても同じ画面が開き、
// ブラウザーの「戻る」でも前の画面に戻れる。どの画面からも同じものを見るので、関数の外に1つだけ持つ
const tab = ref<Tab>('new')
// 編集している作品のID。作品の編集（project）の画面のときだけ使う
const projectId = ref<string | null>(null)

const { leave, arrive, toTop } = useScrollMemory()

// URL に合わせる。今は無い画面の URL なら、代わりに開いた画面の URL に書き直す（「戻る」の履歴は増やさない）
function followUrl() {
  const { hash } = window.location
  const next = parseHash(hash)
  tab.value = next.tab
  projectId.value = next.projectId
  if (hash !== '' && hash !== hashOf(next)) history.replaceState(history.state, '', hashOf(next))
  arrive()
}
followUrl()
window.addEventListener('hashchange', followUrl)

function move(next: Location) {
  const hash = hashOf(next)
  const changed = window.location.hash !== hash
  // 今の画面のスクロールの位置は、中身を入れ替える前に覚える
  if (changed) leave()
  tab.value = next.tab
  if (next.projectId !== null) projectId.value = next.projectId
  if (changed) window.location.hash = hash
}

// 画面を切り替える（作品の編集は、どの作品かが要るので goProject で開く）
function go(next: Page) {
  move({ tab: next, projectId: null })
}

// 作品を開いて、編集の画面に移る
function goProject(id: string) {
  move({ tab: 'project', projectId: id })
}

// 制作の始めの画面を、できた作品の編集の画面に置き換える。履歴は増やさないので、「戻る」で空の画面には戻らない
function replaceWithProject(id: string) {
  const next: Location = { tab: 'project', projectId: id }
  history.replaceState(history.state, '', hashOf(next))
  tab.value = next.tab
  projectId.value = id
  toTop()
}

export function useNavigation() {
  return { tab, projectId, go, goProject, replaceWithProject }
}
