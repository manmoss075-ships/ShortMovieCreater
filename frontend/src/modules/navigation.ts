// 画面のタブ（ページ）。最初に開くホームと、ヘッダーのメニューから開く画面と、「動画を作成」の中の2つの画面
// 「動画を作成」はふだん YouTube の画面を開き、AI の画面へは画面の下のリンクから移る

import type { Localized } from './i18n.ts'
import { SHOW_YOUTUBE_IMPORT } from './youtube.ts'

// home（ホーム）はメニューには出さず、ヘッダーの題字から開く。
// settings（設定）と guide（使い方）はメニューには出さず、ヘッダーの設定（歯車）のボタンから開く。
// 使い方は設定のページの中のタブ（URL は「#/settings/guide」）
export type Tab =
  | 'home'
  | 'create'
  | 'script'
  | 'narration'
  | 'vertical'
  | 'beats'
  | 'movie'
  | 'videos'
  | 'jobs'
  | 'assets'
  | 'guide'
  | 'settings'
export type CreateTab = 'script' | 'youtube'

// ヘッダーのメニュー。大きな項目ごとに、押すと中の項目が下に開く。
// Videos（作った動画）と Jobs（タスクの一覧）は中の項目を持たないので、MENUS のあとに直接のリンクとして並べる（HEADER_LINKS）。
// 素材（assets）はメニューに入れず、ヘッダーの右のアイコンのボタンから開く。
// description は、メニューの中で名前の下に出す短い説明（何ができる画面か）。
// heading があれば、その項目の前に区切りの線を引き、この見出しを添える
export type MenuItem = { label: string; tab: Tab; createTab?: CreateTab; description?: Localized; heading?: Localized }
export type Menu = { label: string; items: MenuItem[] }

const IMPORT_ITEM: MenuItem = {
  label: 'Import',
  tab: 'create',
  createTab: 'youtube',
  description: { en: 'Bring in videos from YouTube', ja: 'YouTubeから取り込む' },
}

export const MENUS: Menu[] = [
  { label: 'Beats', items: [{ label: 'Beat Editor', tab: 'beats', description: { en: 'Make beats', ja: 'ビートを作る' } }] },
  // Movie Editor はタイムラインで動画・画像・音声を並べて、1本の動画にする。
  // Import で YouTube の動画を取り込み、Shorts（画面の中の名前は vertical）で縦型にする。
  // Scenario（画面の中の名前は script）で台本を作って保存し、AI Video で保存した台本を選んで動画にする。
  // Narration でナレーションの台本をAIに書かせて音声にし、AI Video でできた動画に重ねる
  {
    label: 'Movie',
    items: [
      { label: 'Movie Editor', tab: 'movie', description: { en: 'Join and edit videos', ja: '動画をつないで編集する' } },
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

// メニューの横に並べる、中の項目を持たない直接のリンク
export const HEADER_LINKS: MenuItem[] = [
  { label: 'Videos', tab: 'videos' },
  { label: 'Jobs', tab: 'jobs' },
]

// いま開いている画面が、メニューの項目の行き先か
export function isCurrentItem(item: MenuItem, location: Location): boolean {
  return item.tab === location.tab && (item.createTab === undefined || item.createTab === location.createTab)
}

// メニューの項目の URL。「動画を作成」の中の画面を指していない項目は、中の画面を今のままにする
export function hrefOfItem(item: MenuItem, current: CreateTab): string {
  return hashOf({ tab: item.tab, createTab: item.createTab ?? current })
}

// 設定のページの中のタブ
export const SETTINGS_TABS: { id: Tab; label: Localized }[] = [
  { id: 'settings', label: { en: 'General', ja: '全般' } },
  { id: 'guide', label: { en: 'Guide', ja: '使い方' } },
]

// ヘッダーの設定（歯車）のボタンが受け持つタブ
export function isSettingsTab(tab: Tab): boolean {
  return tab === 'settings' || tab === 'guide'
}

const CREATE_TABS: CreateTab[] = ['youtube', 'script']
// 名前がそのまま URL になる画面（「#/videos」など）
const PAGES: Tab[] = ['script', 'narration', 'vertical', 'beats', 'movie', 'videos', 'assets']

export type Location = { tab: Tab; createTab: CreateTab }

// URL の「#/create/youtube」「#/jobs」の部分から、開くタブを決める。
// 「動画を作成」の中の画面は、ほかのタブを見ている間も覚えておけるよう、ほかのタブでは fallback を使う。
// 「動画を作成」で画面の指定が無ければ（「#/create」）、ふだんの YouTube の画面を開く。
// 何も付かない最初の URL ではホームを開く
export function parseHash(hash: string, fallback: CreateTab = 'youtube'): Location {
  const [first, second] = hash.replace(/^#\/?/, '').split('/')
  if (!first || first === 'home') return { tab: 'home', createTab: fallback }
  if (first === 'settings') return { tab: second === 'guide' ? 'guide' : 'settings', createTab: fallback }
  // 「#/guide」は、使い方が上部のタブだったころの URL
  if (first === 'guide') return { tab: 'guide', createTab: fallback }
  // 「#/tasks」は、Jobs がタスクという名前だったころの URL
  if (first === 'jobs' || first === 'tasks') return { tab: 'jobs', createTab: fallback }
  const page = PAGES.find((id) => id === first)
  if (page) return { tab: page, createTab: fallback }
  const createTab = CREATE_TABS.some((id) => id === second) ? (second as CreateTab) : 'youtube'
  return { tab: 'create', createTab }
}

export function hashOf(location: Location): string {
  if (location.tab === 'guide') return '#/settings/guide'
  return location.tab === 'create' ? `#/create/${location.createTab}` : `#/${location.tab}`
}
