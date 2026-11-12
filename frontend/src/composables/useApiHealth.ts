import { onMounted, ref } from 'vue'
import type { ApiState } from '../types/api.ts'

// 画面を開いたときに、バックエンドへ接続できるかを確かめる
export function useApiHealth() {
  const api = ref<ApiState>('checking')

  onMounted(async () => {
    try {
      const res = await fetch('/api/health')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = (await res.json()) as { status: string }
      api.value = body.status === 'ok' ? 'ok' : 'error'
    } catch {
      api.value = 'error'
    }
  })

  return { api }
}
