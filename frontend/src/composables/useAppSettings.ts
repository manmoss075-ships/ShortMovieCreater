import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { AppSettings, Provider, ScriptLanguage } from '../types/api.ts'

// 「設定」の画面の入力値と、読み込み・保存の処理。保存先はバックエンド（backend/data/settings.json）
export function useAppSettings() {
  const scriptProvider = ref<Provider>('openai')
  const scriptLanguage = ref<ScriptLanguage>('en')
  // 保存してある値。入力が変わったか（保存が要るか）を見分けるのに使う
  const saved = ref<AppSettings | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')
  const notice = ref('')

  const changed = computed(
    () =>
      saved.value === null ||
      scriptProvider.value !== saved.value.script_provider ||
      scriptLanguage.value !== saved.value.script_language,
  )

  function apply(settings: AppSettings) {
    scriptProvider.value = settings.script_provider
    scriptLanguage.value = settings.script_language
    saved.value = settings
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/settings')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '設定')
        return
      }
      apply(body as AppSettings)
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      loading.value = false
    }
  }

  async function save() {
    saving.value = true
    error.value = ''
    notice.value = ''
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script_provider: scriptProvider.value,
          script_language: scriptLanguage.value,
        } satisfies AppSettings),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '設定')
        return
      }
      apply(body as AppSettings)
      notice.value = '保存しました。次に台本を作るときから使います。'
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      saving.value = false
    }
  }

  return { scriptProvider, scriptLanguage, changed, loading, saving, error, notice, load, save }
}
