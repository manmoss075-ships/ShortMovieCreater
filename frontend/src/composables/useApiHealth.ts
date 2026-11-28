import { ref } from 'vue'
import type { ApiState } from '../types/api.ts'

// バックエンドへ接続できるか。ヘッダーの設定（歯車）のボタンと設定のページで同じものを見るので、関数の外に1つだけ持つ
const api = ref<ApiState>('checking')

// バックエンドへ接続できるかを確かめる
async function check() {
  api.value = 'checking'
  try {
    const res = await fetch('/api/health')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = (await res.json()) as { status: string }
    api.value = body.status === 'ok' ? 'ok' : 'error'
  } catch {
    api.value = 'error'
  }
}

// バックエンドとの接続状況
export function useApiHealth() {
  return { api, check }
}
