// 画面のタブ（ページ）。上部の大きなタブと、「動画を作成」の中のタブの2段

// settings（設定）は上部のタブには出さず、ヘッダーのボタンから開く
export type Tab = 'create' | 'tasks' | 'assets' | 'guide' | 'settings'
export type CreateTab = 'script' | 'youtube'

// 並び順どおりにタブを出す
export const TABS: { id: Tab; label: string }[] = [
  { id: 'create', label: '動画を作成' },
  { id: 'tasks', label: 'タスク' },
  { id: 'assets', label: '素材' },
  { id: 'guide', label: '使い方' },
]

export const CREATE_TABS: { id: CreateTab; label: string }[] = [
  { id: 'script', label: 'AI動画を作る' },
  { id: 'youtube', label: 'YouTubeの動画を加工' },
]

export type Location = { tab: Tab; createTab: CreateTab }

// URL の「#/create/youtube」「#/tasks」の部分から、開くタブを決める。
// 「動画を作成」の中のタブは、ほかのタブを見ている間も覚えておけるよう、指定が無ければ fallback を使う
export function parseHash(hash: string, fallback: CreateTab = 'script'): Location {
  const [first, second] = hash.replace(/^#\/?/, '').split('/')
  if (first === 'tasks' || first === 'settings') return { tab: first, createTab: fallback }
  if (first === 'assets' || first === 'guide') return { tab: first, createTab: fallback }
  const createTab = CREATE_TABS.some((t) => t.id === second) ? (second as CreateTab) : fallback
  return { tab: 'create', createTab }
}

export function hashOf(location: Location): string {
  return location.tab === 'create' ? `#/create/${location.createTab}` : `#/${location.tab}`
}
