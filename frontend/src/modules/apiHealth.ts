import type { ApiState } from '../types/api.ts'

// バックエンドとの接続状況の表示名
export const API_STATE_LABELS: Record<ApiState, string> = {
  checking: '確認中…',
  ok: '接続OK',
  error: '接続できません',
}
