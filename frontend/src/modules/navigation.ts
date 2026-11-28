// 画面のタブ（ページ）。上部の大きなタブと、「動画を作成」の中の2つの画面
// 「動画を作成」はふだん YouTube の画面を開き、AI の画面へは画面の下のリンクから移る

// settings（設定）と guide（使い方）は上部のタブには出さず、ヘッダーの設定（歯車）のボタンから開く。
// 使い方は設定のページの中のタブ（URL は「#/settings/guide」）
export type Tab = 'create' | 'concat' | 'beats' | 'tasks' | 'assets' | 'guide' | 'settings'
export type CreateTab = 'script' | 'youtube'

// 並び順どおりにタブを出す
export const TABS: { id: Tab; label: string }[] = [
  { id: 'create', label: '動画を作成' },
  { id: 'concat', label: '動画をつなげる' },
  { id: 'beats', label: 'ビートを作る' },
  { id: 'tasks', label: 'タスク' },
  { id: 'assets', label: '素材' },
]

// 設定のページの中のタブ
export const SETTINGS_TABS: { id: Tab; label: string }[] = [
  { id: 'settings', label: '全般' },
  { id: 'guide', label: '使い方' },
]

// ヘッダーの設定（歯車）のボタンが受け持つタブ
export function isSettingsTab(tab: Tab): boolean {
  return tab === 'settings' || tab === 'guide'
}

const CREATE_TABS: CreateTab[] = ['youtube', 'script']

export type Location = { tab: Tab; createTab: CreateTab }

// URL の「#/create/youtube」「#/tasks」の部分から、開くタブを決める。
// 「動画を作成」の中の画面は、ほかのタブを見ている間も覚えておけるよう、ほかのタブでは fallback を使う。
// 「動画を作成」で画面の指定が無ければ（「#/create」や、「#」の無い最初の URL）、ふだんの YouTube の画面を開く
export function parseHash(hash: string, fallback: CreateTab = 'youtube'): Location {
  const [first, second] = hash.replace(/^#\/?/, '').split('/')
  if (first === 'settings') return { tab: second === 'guide' ? 'guide' : 'settings', createTab: fallback }
  // 「#/guide」は、使い方が上部のタブだったころの URL
  if (first === 'guide') return { tab: 'guide', createTab: fallback }
  if (first === 'tasks' || first === 'concat' || first === 'beats' || first === 'assets') {
    return { tab: first, createTab: fallback }
  }
  const createTab = CREATE_TABS.some((id) => id === second) ? (second as CreateTab) : 'youtube'
  return { tab: 'create', createTab }
}

export function hashOf(location: Location): string {
  if (location.tab === 'guide') return '#/settings/guide'
  return location.tab === 'create' ? `#/create/${location.createTab}` : `#/${location.tab}`
}
