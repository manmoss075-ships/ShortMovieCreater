import { ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { LayoutJob } from '../types/api.ts'
import { useJobs } from './useJobs.ts'

// 取り込んだ動画を縦型（9:16）のレイアウトに組み立てるフォームの入力値と、組み立てを依頼する処理。
// 組み立ては裏で進むので、依頼できたら新しいタスクを開く。
// 初期値は、取り込んだ YouTube の動画のタイトルとチャンネル名
export function useLayoutForm(assetId: string, initialTitle: string, initialArtist: string) {
  const title = ref(initialTitle)
  const artist = ref(initialArtist)
  const bottomText = ref('')
  const loading = ref(false)
  const error = ref('')
  const { addJob } = useJobs()

  async function submit() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/videos/layouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asset_id: assetId,
          title: title.value,
          artist: artist.value,
          bottom_text: bottomText.value,
        }),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '縦型の動画')
        return
      }
      addJob(body as LayoutJob)
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      loading.value = false
    }
  }

  return { title, artist, bottomText, loading, error, submit }
}
