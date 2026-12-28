import type { ValidationIssue } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// アプリの本体（バックエンド）につながらないときの文面。どの画面でも同じものを使う
export const CANNOT_CONNECT: Localized = {
  en: 'Cannot reach the app. Check that Docker is running.',
  ja: 'アプリの本体につながりません。Docker が動いているか確かめてください。',
}

// バックエンドのエラー応答の中身から、画面に出す文章を作る。
// body は JSON として読めた応答。読めなかったときは null を渡す。
// バックエンドが返した文面（detail）はそのまま出す。自前で作る文面だけ、英語と日本語の両方を返す。
// what は何に失敗したか。ja は「〜を作れませんでした」につながる名詞（例: 素材の一覧）、
// en は「… failed」につながる名詞句（例: Loading the asset list）
export function errorMessage(body: unknown, status: number, what: Localized): string | Localized {
  const detail = (body as { detail?: string | ValidationIssue[] } | null)?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((issue) => {
        const field = issue.loc.slice(1).join('.')
        const message = issue.msg.replace(/^Value error, /, '')
        return field ? `${field}: ${message}` : message
      })
      .join('\n')
  }
  // 本体が止まっていると、画面の中継（Vite）が理由の文面を付けずに 502 を返す
  if (status === 502) return CANNOT_CONNECT
  return {
    en: `${what.en} failed (HTTP ${status}). If it still fails when you try again, see Troubleshooting in Settings.`,
    ja: `${what.ja}を作れませんでした（HTTP ${status}）。もう一度試しても直らなければ、「設定」の「困ったとき」を見てください。`,
  }
}
