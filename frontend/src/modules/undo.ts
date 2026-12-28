import { errorMessage } from './apiError.ts'
import type { Localized } from './i18n.ts'

// 削除したものを「元に戻す」ための、文言と並びの計算。Vue も fetch も使わない

// 知らせに出す名前の長さの上限（文字数）。長い名前で知らせが大きくならないようにする
const MAX_NAME_LENGTH = 40

function shortName(name: string): string {
  const letters = [...name]
  return letters.length > MAX_NAME_LENGTH ? `${letters.slice(0, MAX_NAME_LENGTH).join('')}…` : name
}

// 削除した知らせの文。kind は種類の呼び名、note は後ろに添える文（無ければ付けない）
export function deletedMessage(kind: Localized, name: string | Localized, note?: Localized): Localized {
  const { en, ja } = typeof name === 'string' ? { en: name, ja: name } : name
  return {
    en: `Deleted the ${kind.en.toLowerCase()} “${shortName(en)}”${note ? `. ${note.en}` : ''}`,
    ja: `${kind.ja}「${shortName(ja)}」を削除しました${note ? `。${note.ja}` : ''}`,
  }
}

// 元に戻せなかった理由。バックエンドの文面があればそれを、無ければ決まった文を使う
export function restoreError(body: unknown, status: number): Localized | string {
  const detail = (body as { detail?: unknown } | null)?.detail
  if (typeof detail === 'string' || status === 502) return errorMessage(body, status, { en: 'Undoing the deletion', ja: '削除の取り消し' })
  return {
    en: `Could not undo the deletion (HTTP ${status}). If it still fails when you try again, see Troubleshooting in Settings.`,
    ja: `元に戻せませんでした（HTTP ${status}）。もう一度試しても直らなければ、「設定」の「困ったとき」を見てください。`,
  }
}

// 新しい順の一覧に、戻した item を日時（dateOf）の位置に入れる。同じIDのものがあれば置き換える
export function putByDate<T extends { id: string }>(list: T[], item: T, dateOf: (item: T) => string): T[] {
  const others = list.filter((other) => other.id !== item.id)
  const time = Date.parse(dateOf(item))
  const index = others.findIndex((other) => Date.parse(dateOf(other)) < time)
  return index < 0 ? [...others, item] : [...others.slice(0, index), item, ...others.slice(index)]
}
