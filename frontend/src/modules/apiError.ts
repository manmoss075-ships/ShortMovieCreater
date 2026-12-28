import type { ValidationIssue } from '../types/api.ts'
import type { Localized } from './i18n.ts'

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
  return {
    en: `${what.en} failed (HTTP ${status}). Check the cause with docker compose logs backend.`,
    ja: `${what.ja}を作れませんでした（HTTP ${status}）。docker compose logs backend で原因を確認してください。`,
  }
}
