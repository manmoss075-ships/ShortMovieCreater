import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { totalSeconds as sumSeconds } from '../modules/script.ts'
import type { Provider, Script } from '../types/api.ts'
import { useAssets } from './useAssets.ts'

// 台本作成フォームの入力値と、台本を作る処理
export function useScriptForm() {
  const theme = ref('')
  const durationSeconds = ref(30)
  const instructions = ref('')
  const provider = ref<Provider | ''>('')

  const loading = ref(false)
  const error = ref('')
  const script = ref<Script | null>(null)
  const { assetIds } = useAssets()

  const totalSeconds = computed(() => (script.value ? sumSeconds(script.value) : 0))

  async function submit() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/scripts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: theme.value,
          duration_seconds: durationSeconds.value,
          instructions: instructions.value,
          // 空のときは送らず、バックエンドの既定のプロバイダーに任せる
          provider: provider.value || undefined,
          asset_ids: assetIds(),
        }),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '台本')
        return
      }
      script.value = body as Script
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      loading.value = false
    }
  }

  return { theme, durationSeconds, instructions, provider, loading, error, script, totalSeconds, submit }
}
