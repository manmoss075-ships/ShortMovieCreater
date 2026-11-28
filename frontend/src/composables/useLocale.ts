import { computed, ref, watch } from 'vue'
import { browserLocale, intlLocale, translate, type Locale, type Localized } from '../modules/i18n.ts'

// 設定で選んだ表示言語。null ならブラウザーの言語に合わせる。どの画面からも同じものを見るので、関数の外に1つだけ持つ
const preference = ref<Locale | null>(null)
const fromBrowser = browserLocale(navigator.languages?.length ? navigator.languages : [navigator.language])
const locale = computed<Locale>(() => preference.value ?? fromBrowser)

// 読み上げソフトや翻訳の機能が言語を見分けられるよう、<html lang> を合わせる
watch(locale, (next) => document.documentElement.setAttribute('lang', next), { immediate: true })

// 文言を今の言語にする。文字列（バックエンドが返した文面など）は、そのまま返す
function t(text: Localized | string): string {
  return typeof text === 'string' ? text : translate(text, locale.value)
}

// 設定から読んだ・保存した表示言語を反映する
function setPreference(next: Locale | null) {
  preference.value = next
}

// 画面を開いたときに、保存してある表示言語を読む。読めなければブラウザーの言語のまま
async function loadPreference() {
  try {
    const res = await fetch('/api/settings')
    if (!res.ok) return
    const body = (await res.json()) as { ui_locale?: Locale | null }
    preference.value = body.ui_locale ?? null
  } catch {
    // バックエンドにつながらないときは、ブラウザーの言語で出す（つながらないことは別の場所で知らせる）
  }
}

// 表示言語と、文言を今の言語にする t()
export function useLocale() {
  return { locale, preference, intl: computed(() => intlLocale(locale.value)), t, setPreference, loadPreference }
}
