// 画面（ページ）と、その URL。制作（新しい作品の始まり）・作品の一覧・作品の編集・Beat Editor・素材・設定（と使い方）

import type { Localized } from './i18n.ts'
import { isFileId } from './savedDraft.ts'

// new は制作の始めの画面（最初に開く。まだ作品は無い）、projects は作品の一覧、project は1つの作品の編集（URL は「#/projects/<ID>」）。
// beats（Beat Editor）は、作品の音楽と素材の画面から開く。
// 使い方（guide）は設定のページの中のタブ（URL は「#/settings/guide」）
export type Tab = 'new' | 'projects' | 'project' | 'beats' | 'assets' | 'guide' | 'settings'
export type Page = Exclude<Tab, 'project'>

// ヘッダーに並べる画面
export type HeaderTab = 'new' | 'projects' | 'assets' | 'settings'
export const HEADER_LINKS: { label: Localized; tab: HeaderTab }[] = [
  { label: { en: 'Create', ja: '制作' }, tab: 'new' },
  { label: { en: 'Projects', ja: '作品' }, tab: 'projects' },
  { label: { en: 'Assets', ja: '素材' }, tab: 'assets' },
  { label: { en: 'Settings', ja: '設定' }, tab: 'settings' },
]

// ヘッダーのどのリンクの画面にいるか。作品を直している間は「制作」、Beat Editor にいる間は「素材」、使い方を見ている間は「設定」とみなす
export function currentLink(tab: Tab): HeaderTab {
  if (tab === 'project') return 'new'
  if (tab === 'beats') return 'assets'
  return tab === 'guide' ? 'settings' : tab
}

// 設定のページの中のタブ
export const SETTINGS_TABS: { id: 'settings' | 'guide'; label: Localized }[] = [
  { id: 'settings', label: { en: 'General', ja: '全般' } },
  { id: 'guide', label: { en: 'Guide', ja: '使い方' } },
]

// projectId は、開いている作品。作品の編集（project）のときだけ持つ
export type Location = { tab: Tab; projectId: string | null }

// URL の「#/assets」の部分から、開く画面を決める。
// 知らない URL と、今は無い画面（動画の取り込み・台本・読み上げ・縦型の動画・タスクの一覧など）の URL では、
// 制作の始めの画面を開く
export function parseHash(hash: string): Location {
  const [first, second] = hash.replace(/^#\/?/, '').split('/')
  if (first === 'projects' && isFileId(second)) return { tab: 'project', projectId: second }
  if (first === 'settings') return { tab: second === 'guide' ? 'guide' : 'settings', projectId: null }
  // 「#/guide」は、使い方が上部のタブだったころの URL
  if (first === 'projects' || first === 'guide' || first === 'beats' || first === 'assets') return { tab: first, projectId: null }
  return { tab: 'new', projectId: null }
}

export function hashOf({ tab, projectId = null }: { tab: Tab; projectId?: string | null }): string {
  if (tab === 'guide') return '#/settings/guide'
  return tab === 'project' && projectId ? `#/projects/${projectId}` : `#/${tab}`
}
