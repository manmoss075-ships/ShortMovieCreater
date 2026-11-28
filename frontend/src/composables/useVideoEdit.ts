import { ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { VideoJob } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'

// 作ってある動画を修正するフォームの入力値と、修正のタスクを依頼する処理。
// 修正も裏で進むので、依頼できたら新しいタスクの画面へ移る（もとの動画のタスクは残る）。
// getVideoId は、もとにする動画のIDを返す関数
export function useVideoEdit(getVideoId: () => string) {
  const { t } = useLocale()
  const instructions = ref('')
  const loading = ref(false)
  const error = ref('')
  const { addJob } = useJobs()

  async function submit() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch(`/api/videos/${getVideoId()}/edits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions: instructions.value }),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Requesting the edited video', ja: '修正した動画' }))
        return
      }
      instructions.value = ''
      addJob(body as VideoJob)
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    } finally {
      loading.value = false
    }
  }

  return { instructions, loading, error, submit }
}
