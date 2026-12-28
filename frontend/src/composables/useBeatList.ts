import { ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { BeatSummary } from '../types/api.ts'
import { useLocale } from './useLocale.ts'

// 保存してあるビートの一覧。素材の画面に出す
export function useBeatList() {
  const { t } = useLocale()
  const beats = ref<BeatSummary[]>([])
  const loading = ref(false)
  const error = ref('')

  async function reload() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/beats')
      const body: unknown = await res.json().catch(() => null)
      if (res.ok) beats.value = body as BeatSummary[]
      else error.value = t(errorMessage(body, res.status, { en: 'Loading the saved beats', ja: '保存したビートの一覧' }))
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      loading.value = false
    }
  }

  return { beats, loading, error, reload }
}
