import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { totalSeconds as sumSeconds } from '../modules/script.ts'
import { canGenerate } from '../modules/video.ts'
import type { Script, Video, VideoOrientation } from '../types/api.ts'

// 動画作成フォームの入力値と、台本から動画を作る処理。
// getScript は、動画のもとにする台本を返す関数
export function useVideoForm(getScript: () => Script) {
  const orientation = ref<VideoOrientation>('vertical')
  const instructions = ref('')

  const loading = ref(false)
  const error = ref('')
  const video = ref<Video | null>(null)

  const totalSeconds = computed(() => Math.round(sumSeconds(getScript())))
  const lengthOk = computed(() => canGenerate(totalSeconds.value))

  async function submit() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script: getScript(),
          orientation: orientation.value,
          instructions: instructions.value,
        }),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '動画')
        return
      }
      video.value = body as Video
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      loading.value = false
    }
  }

  return { orientation, instructions, loading, error, video, totalSeconds, lengthOk, submit }
}
