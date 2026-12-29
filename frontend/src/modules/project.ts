// 作品（いつでも続きから直せる、編集の中身）の形と、一覧に出す文言。Vue も fetch も使わない

import type { ProjectInput, ProjectSummary } from '../types/api.ts'
import { searchKey } from './asset.ts'
import { withoutExtension } from './fileDrop.ts'
import type { Localized } from './i18n.ts'
import { videoTotal } from './movie.ts'
import { type MovieEdit, parseMovieEdit, serializeMovieEdit } from './movieEdit.ts'
import { isRecord } from './savedDraft.ts'

// 作品に付けられる名前の長さ。バックエンドの schemas/project.py と同じ値
export const MAX_PROJECT_TITLE_LENGTH = 200

// 名前の無い作品の呼び名
export const UNTITLED_PROJECT: Localized = { en: 'Untitled project', ja: '名前のない作品' }

// ---- 保存する形

// 新しい作品の中身。縦で始める。項目ごとの既定は parseMovieEdit() が持つ
export function emptyEdit(title = ''): MovieEdit {
  const edit = parseMovieEdit(serializeMovieEdit({ title, orientation: 'vertical' } as MovieEdit))
  if (!edit) throw new Error('空の作品を作れませんでした')
  return edit
}

// 編集の状態を、保存する作品の中身にする。edit は serializeMovieEdit() の形（版と中身）から、次の2つを除いたもの。
// - 名前: 作品の title に持つ。名前だけを変えたときに、書き出したあとに中身が変わったことにしないため
// - クリップの key: 開くたびに付け直すので、残すと、開いて閉じただけで中身が変わったことになるため
export function projectInputOf(edit: MovieEdit): ProjectInput {
  const saved = JSON.parse(serializeMovieEdit(edit), (key, value: unknown) => (key === 'key' ? undefined : value)) as Record<string, unknown>
  if (isRecord(saved.edit)) delete saved.edit.title
  const first = edit.videoClips[0]
  return {
    // 前後の空白は、バックエンドが除いて保存する
    title: edit.title.trim(),
    orientation: edit.orientation,
    seconds: videoTotal(edit.videoClips),
    cover: first ? { url: first.source.url, at_seconds: first.source.sourceSeconds === null ? 0 : first.start } : null,
    edit: saved,
  }
}

// 保存してある作品の中身を、編集の状態に戻す。読めなければ null
export function projectEditOf(content: Pick<ProjectInput, 'title' | 'edit'>): MovieEdit | null {
  const edit = parseMovieEdit(JSON.stringify(content.edit))
  return edit && { ...edit, title: content.title }
}

// 作品の中身を、比べるための1つの文字列にする。バックエンドから受け取ったものとも比べられるよう、項目の順を決めておく
// AIの台本と待っているものは、あるときだけ入れる
export function projectText({ title, orientation, seconds, cover, edit, ai_script, ai_waits }: ProjectInput): string {
  return JSON.stringify({
    title,
    orientation,
    seconds,
    cover: cover && { url: cover.url, at_seconds: cover.at_seconds },
    edit,
    ...(ai_script ? { ai_script } : {}),
    ...(ai_waits && ai_waits.length > 0 ? { ai_waits } : {}),
  })
}

// projectText() で文字列にしたものを、作品の中身に戻す
export function projectOfText(text: string): ProjectInput {
  return JSON.parse(text) as ProjectInput
}

// ---- 一覧

// 書き出しの状態
export function projectStatus(project: Pick<ProjectSummary, 'exports' | 'changed'>): Localized {
  if (project.exports.length === 0) return { en: 'Editing', ja: '編集中' }
  if (project.changed) return { en: 'Changed since export', ja: '書き出し後に変更あり' }
  return { en: 'Exported', ja: '書き出し済み' }
}

// 名前の一部で一覧を絞る。nameOf は、画面に出している名前を返す
export function filterProjects(projects: ProjectSummary[], query: string, nameOf: (project: ProjectSummary) => string): ProjectSummary[] {
  const key = searchKey(query)
  return projects.filter((project) => searchKey(nameOf(project)).includes(key))
}

// 日付を「今日」「昨日」「12月24日」の形にする（今年でなければ年も付ける）。読めなければ空文字
export function formatDay(iso: string, now: Date = new Date()): Localized {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return { en: '', ja: '' }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (date.toDateString() === now.toDateString()) return { en: 'today', ja: '今日' }
  if (date.toDateString() === yesterday.toDateString()) return { en: 'yesterday', ja: '昨日' }
  const day = { en: `${date.getMonth() + 1}/${date.getDate()}`, ja: `${date.getMonth() + 1}月${date.getDate()}日` }
  if (date.getFullYear() === now.getFullYear()) return day
  return { en: `${date.getFullYear()}/${day.en}`, ja: `${date.getFullYear()}年${day.ja}` }
}

// 日時を「今日 14:20」の形にする
export function formatDayTime(iso: string, now: Date = new Date()): Localized {
  const date = new Date(iso)
  const day = formatDay(iso, now)
  if (!day.en) return day
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
  return { en: `${day.en} ${time}`, ja: `${day.ja} ${time}` }
}

// 素材や動画の名前から、作品の名前にする（「.mov」などの拡張子を除く）
export function projectTitleOf(name: string): string {
  return withoutExtension(name.trim()).slice(0, MAX_PROJECT_TITLE_LENGTH)
}
