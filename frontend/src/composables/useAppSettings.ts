import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import type { AppSettings, Provider, ScriptLanguage, UiLocale } from '../types/api.ts'
import { useLocale } from './useLocale.ts'

const WHAT = { en: 'Loading the settings', ja: '設定' }
const CANNOT_CONNECT = { en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' }

// 「設定」の画面の入力値と、読み込み・保存の処理。保存先はバックエンド（backend/data/settings.json）
export function useAppSettings() {
  const { t, setPreference } = useLocale()
  const scriptProvider = ref<Provider>('openai')
  const scriptLanguage = ref<ScriptLanguage>('en')
  // 表示言語。null ならブラウザーの言語に合わせる
  const uiLocale = ref<UiLocale | null>(null)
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
      scriptLanguage.value !== saved.value.script_language ||
      uiLocale.value !== saved.value.ui_locale,
  )

  function apply(settings: AppSettings) {
    scriptProvider.value = settings.script_provider
    scriptLanguage.value = settings.script_language
    uiLocale.value = settings.ui_locale ?? null
    saved.value = { ...settings, ui_locale: settings.ui_locale ?? null }
    setPreference(uiLocale.value)
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/settings')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, WHAT))
        return
      }
      apply(body as AppSettings)
    } catch {
      error.value = t(CANNOT_CONNECT)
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
          ui_locale: uiLocale.value,
        } satisfies AppSettings),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Saving the settings', ja: '設定' }))
        return
      }
      apply(body as AppSettings)
      notice.value = t({ en: 'Saved.', ja: '保存しました。' })
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      saving.value = false
    }
  }

  return { scriptProvider, scriptLanguage, uiLocale, changed, loading, saving, error, notice, load, save }
}
