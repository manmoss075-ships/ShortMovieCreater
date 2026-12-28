import type { ApiState } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// バックエンドとの接続状況の表示名
export const API_STATE_LABELS: Record<ApiState, Localized> = {
  checking: { en: 'Checking…', ja: '確認中…' },
  ok: { en: 'Connected', ja: '接続OK' },
  error: { en: 'Cannot reach the app', ja: 'つながりません' },
}
