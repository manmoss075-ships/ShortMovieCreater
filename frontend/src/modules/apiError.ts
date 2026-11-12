import type { ValidationIssue } from '../types/api.ts'

// バックエンドのエラー応答の中身から、画面に出す文章を作る。
// body は JSON として読めた応答。読めなかったときは null を渡す
export function errorMessage(body: unknown, status: number, what: string): string {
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
  return `${what}を作れませんでした（HTTP ${status}）。docker compose logs backend で原因を確認してください。`
}
