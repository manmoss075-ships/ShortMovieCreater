// 画面の表示言語（locale）。画面の文言は、英語と日本語を並べた Localized で書き、
// 表示するときに composables/useLocale.ts の t() で今の言語のほうを選ぶ。
// 翻訳のライブラリは使わない（文言の数が少なく、キーの一覧を別に持つより、使う場所に並べたほうが直しやすい）

export type Locale = 'en' | 'ja'

// 英語と日本語を並べた文言
export type Localized = { en: string; ja: string }

export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
]

// ブラウザーの言語から決める。日本語なら日本語、それ以外は英語
export function browserLocale(languages: readonly string[]): Locale {
  return languages.some((language) => language.toLowerCase().startsWith('ja')) ? 'ja' : 'en'
}

export function translate(text: Localized, locale: Locale): string {
  return text[locale]
}

// 日付の表示に使う、Intl の locale
export function intlLocale(locale: Locale): string {
  return locale === 'ja' ? 'ja-JP' : 'en-US'
}
