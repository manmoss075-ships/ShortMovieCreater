import { ref } from 'vue'
import { hashOf, parseHash, type CreateTab, type MenuItem, type Tab } from '../modules/navigation.ts'

// いま開いているタブ。URL の「#/create/youtube」などと合わせるので、再読み込みしても同じタブが開き、
// ブラウザーの「戻る」でも前のタブに戻れる。どの画面からも同じものを見るので、関数の外に1つだけ持つ
const initial = parseHash(window.location.hash)
const tab = ref<Tab>(initial.tab)
// 「動画を作成」の中のタブ。タスクを見に行って戻ったときに、同じタブを開く
const createTab = ref<CreateTab>(initial.createTab)
// 編集している作品のID。作品の編集（project）のタブのときだけ使う
const projectId = ref<string | null>(initial.projectId)

window.addEventListener('hashchange', () => {
  const next = parseHash(window.location.hash, createTab.value)
  tab.value = next.tab
  createTab.value = next.createTab
  projectId.value = next.projectId
})

function update() {
  const hash = hashOf({ tab: tab.value, createTab: createTab.value, projectId: projectId.value })
  if (window.location.hash !== hash) window.location.hash = hash
}

// 画面を切り替える（作品の編集は、どの作品かが要るので goProject で開く）
function go(next: Exclude<Tab, 'project'>) {
  tab.value = next
  update()
}

// 「動画を作成」の中のタブを開く
function goCreate(next: CreateTab) {
  tab.value = 'create'
  createTab.value = next
  update()
}

// 作品を開いて、編集の画面に移る
function goProject(id: string) {
  tab.value = 'project'
  projectId.value = id
  update()
}

// ヘッダーのメニューの項目を開く
function goItem(item: MenuItem) {
  if (item.createTab) goCreate(item.createTab)
  else go(item.tab)
}

// タブの切り替え
export function useNavigation() {
  return { tab, createTab, projectId, go, goCreate, goProject, goItem }
}
