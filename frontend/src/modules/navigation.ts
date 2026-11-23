// 画面上部のタブ（ページ）

export type Tab = 'create' | 'tasks' | 'assets'

// 並び順どおりにタブを出す
export const TABS: { id: Tab; label: string }[] = [
  { id: 'create', label: '作成' },
  { id: 'tasks', label: 'タスク' },
  { id: 'assets', label: '素材' },
]

// URL の「#/tasks」の部分から、開くタブを決める。知らない値なら作成のタブ
export function tabFromHash(hash: string): Tab {
  const id = hash.replace(/^#\/?/, '')
  return TABS.some((tab) => tab.id === id) ? (id as Tab) : 'create'
}

export function hashOf(tab: Tab): string {
  return `#/${tab}`
}
