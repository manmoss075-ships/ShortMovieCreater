// 画面のタブ（ページ）。最初に開く作品の一覧と、作品の編集と、ヘッダーから開く画面と、「動画を作成」の中の2つの画面
// 「動画を作成」はふだん YouTube の画面を開き、AI の画面へは画面の下のリンクから移る

import type { Localized } from './i18n.ts'
import { isFileId } from './savedDraft.ts'
import { SHOW_YOUTUBE_IMPORT } from './youtube.ts'

// projects は作品の一覧、project は1つの作品の編集（URL は「#/projects/<ID>」）。
// 使い方（guide）はヘッダーには出さない。
// 使い方は設定のページの中のタブ（URL は「#/settings/guide」）
export type Tab =
  | 'projects'
  | 'project'
  | 'create'
  | 'script'
  | 'narration'
  | 'vertical'
  | 'beats'
  | 'jobs'
  | 'assets'
  | 'guide'
  | 'settings'
export type CreateTab = 'script' | 'youtube'

// ヘッダーのメニュー。大きな項目ごとに、押すと中の項目が下に開く。
// 作品・素材・設定はヘッダーの左に直接のリンクで並べ（HEADER_LINKS）、Jobs（タスクの一覧）は MENUS のあとに並べる（JOBS_ITEM）。
// description は、メニューの中で名前の下に出す短い説明（何ができる画面か）。
// heading があれば、その項目の前に区切りの線を引き、この見出しを添える
export type MenuItem = { label: string | Localized; tab: Exclude<Tab, 'project'>; createTab?: CreateTab; description?: Localized; heading?: Localized }
export type Menu = { label: string; items: MenuItem[] }

const IMPORT_ITEM: MenuItem = {
  label: 'Import',
  tab: 'create',
  createTab: 'youtube',
  description: { en: 'Bring in videos from YouTube', ja: 'YouTubeから取り込む' },
}

export const MENUS: Menu[] = [
  { label: 'Beats', items: [{ label: 'Beat Editor', tab: 'beats', description: { en: 'Make beats', ja: 'ビートを作る' } }] },
  // タイムラインで動画を組む画面（Movie Editor）は、作品から開くのでここには出さない。
  // Import で YouTube の動画を取り込み、Shorts（画面の中の名前は vertical）で縦型にする。
  // Scenario（画面の中の名前は script）で台本を作って保存し、AI Video で保存した台本を選んで動画にする。
  // Narration でナレーションの台本をAIに書かせて音声にし、AI Video でできた動画に重ねる
  {
    label: 'Movie',
    items: [
      ...(SHOW_YOUTUBE_IMPORT ? [IMPORT_ITEM] : []),
      { label: 'Shorts', tab: 'vertical', description: { en: 'Make it vertical and add text', ja: '縦型にして文字を入れる' } },
      {
        label: 'Scenario',
        tab: 'script',
        description: { en: 'Write a script with AI', ja: 'AIで台本を作る' },
        heading: { en: 'Uses AI (costs money)', ja: 'AIを使う（料金がかかります）' },
      },
      { label: 'Narration', tab: 'narration', description: { en: 'Make a voice-over with AI', ja: 'AIで読み上げの音声を作る' } },
      { label: 'AI Video', tab: 'create', createTab: 'script', description: { en: 'Make a video from a script', ja: '台本から動画を作る' } },
    ],
  },
]

// ヘッダーの左に並べる、おもな画面
export const HEADER_LINKS: MenuItem[] = [
  { label: { en: 'Projects', ja: '作品' }, tab: 'projects' },
  { label: { en: 'Assets', ja: '素材' }, tab: 'assets' },
  { label: { en: 'Settings', ja: '設定' }, tab: 'settings' },
]

// メニューの横に並べる、タスクの一覧へのリンク
export const JOBS_ITEM: MenuItem = { label: 'Jobs', tab: 'jobs' }

// いま開いている画面が、メニューの項目の行き先か
export function isCurrentItem(item: MenuItem, location: Pick<Location, 'tab' | 'createTab'>): boolean {
  return item.tab === location.tab && (item.createTab === undefined || item.createTab === location.createTab)
}

// メニューの項目の URL。「動画を作成」の中の画面を指していない項目は、中の画面を今のままにする
export function hrefOfItem(item: MenuItem, current: CreateTab): string {
  return hashOf({ tab: item.tab, createTab: item.createTab ?? current })
}

// ヘッダーの左のリンクの画面にいるか。作品を開いている間は「作品」、使い方を見ている間は「設定」にいるとみなす
export function isCurrentLink(item: MenuItem, tab: Tab): boolean {
  if (item.tab === 'projects') return tab === 'projects' || tab === 'project'
  return item.tab === 'settings' ? isSettingsTab(tab) : item.tab === tab
}

// 設定のページの中のタブ
export const SETTINGS_TABS: { id: 'settings' | 'guide'; label: Localized }[] = [
  { id: 'settings', label: { en: 'General', ja: '全般' } },
  { id: 'guide', label: { en: 'Guide', ja: '使い方' } },
]

// ヘッダーの「設定」が受け持つタブ
export function isSettingsTab(tab: Tab): boolean {
  return tab === 'settings' || tab === 'guide'
}

const CREATE_TABS: CreateTab[] = ['youtube', 'script']
// 名前がそのまま URL になる画面（「#/assets」など）
const PAGES: Exclude<Tab, 'project'>[] = ['script', 'narration', 'vertical', 'beats', 'assets']
// 作品の一覧にまとめた、前の画面の URL
const MOVED_TO_PROJECTS = ['home', 'movie', 'videos']

// projectId は、開いている作品。作品の編集（project）のときだけ持つ
export type Location = { tab: Tab; createTab: CreateTab; projectId: string | null }

// URL の「#/create/youtube」「#/jobs」の部分から、開くタブを決める。
// 「動画を作成」の中の画面は、ほかのタブを見ている間も覚えておけるよう、ほかのタブでは fallback を使う。
// 「動画を作成」で画面の指定が無ければ（「#/create」）、ふだんの YouTube の画面を開く。
// 何も付かない最初の URL と、作品のIDの形がおかしい URL では、作品の一覧を開く
export function parseHash(hash: string, fallback: CreateTab = 'youtube'): Location {
  const [first, second] = hash.replace(/^#\/?/, '').split('/')
  const at = (tab: Tab): Location => ({ tab, createTab: fallback, projectId: null })
  if (first === 'projects' && isFileId(second)) return { ...at('project'), projectId: second }
  if (!first || first === 'projects' || MOVED_TO_PROJECTS.includes(first)) return at('projects')
  if (first === 'settings') return at(second === 'guide' ? 'guide' : 'settings')
  // 「#/guide」は、使い方が上部のタブだったころの URL
  if (first === 'guide') return at('guide')
  // 「#/tasks」は、Jobs がタスクという名前だったころの URL
  if (first === 'jobs' || first === 'tasks') return at('jobs')
  const page = PAGES.find((id) => id === first)
  if (page) return at(page)
  const createTab = CREATE_TABS.some((id) => id === second) ? (second as CreateTab) : 'youtube'
  return { tab: 'create', createTab, projectId: null }
}

export function hashOf(location: Pick<Location, 'tab' | 'createTab'> & Partial<Location>): string {
  if (location.tab === 'guide') return '#/settings/guide'
  if (location.tab === 'project' && location.projectId) return `#/projects/${location.projectId}`
  return location.tab === 'create' ? `#/create/${location.createTab}` : `#/${location.tab}`
}
