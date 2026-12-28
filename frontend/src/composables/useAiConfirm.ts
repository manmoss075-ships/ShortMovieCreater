import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { type AiInput, priceNote } from '../modules/aiPrice.ts'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import type { AiInfo, AiPurpose } from '../types/api.ts'

// AIを呼ぶボタンの決まり。1回目に押すと、使うモデルとAPIキーを確かめて、何を作るかと料金の目安を出す。
// もう1回押して、はじめて頼む。確かめるのも、押したときだけ（AWS に問い合わせることがあるため）

export type AiReason = string | Localized

// 目安が出てからこの時間（ミリ秒）は、押しても頼まない。続けて2回押しただけで、読まずに頼んでしまわないように
const READ_MS = 400

const KEY_NAMES: Record<AiInfo['provider'], string> = { openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY' }

// APIキーが無いことと、入れる場所
function noKey({ provider }: AiInfo): Localized {
  const name = KEY_NAMES[provider]
  return {
    en: `There is no API key for this AI. Write ${name}=your key in backend/.env, then restart the app.`,
    ja: `このAIのAPIキーがありません。backend/.env に「${name}=キー」の形で書いて、アプリを起動し直してください。`,
  }
}

// 使うモデルとAPIキーを確かめる。AIは呼ばない。頼めなければ、その理由を返す
export async function checkAi(purpose: AiPurpose): Promise<{ info: AiInfo } | { reason: AiReason }> {
  try {
    const res = await fetch(`/api/ai/info/${purpose}`)
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) return { reason: errorMessage(body, res.status, { en: 'Checking the AI settings', ja: '料金の目安' }) }
    const info = body as AiInfo
    return info.key_available ? { info } : { reason: noKey(info) }
  } catch {
    return { reason: CANNOT_CONNECT }
  }
}

type Options = {
  purpose: () => AiPurpose
  // 作る動画の長さ（秒）。動画でなければ null
  seconds: () => number | null
  // 依頼文のほかに渡すもの
  input: () => AiInput
  // 頼む中身。目安を出したあとに変わったら、目安を消して、確かめるところからやり直す
  signature: () => string
  // 頼む。頼めなければ、その理由を返す
  run: () => Promise<AiReason | null>
}

export function useAiConfirm({ purpose, seconds, input, signature, run }: Options) {
  const state = ref<'idle' | 'checking' | 'confirm' | 'running'>('idle')
  const info = ref<AiInfo | null>(null)
  const reason = ref<AiReason | null>(null)
  let shownAt = 0
  let gone = false
  onBeforeUnmount(() => (gone = true))

  const price = computed(() => (info.value ? priceNote(info.value, seconds(), input()) : null))

  // 確かめて、目安を出す。confirmed は、もう出してあった目安
  async function check(confirmed: AiInfo | null): Promise<boolean> {
    const asked = signature()
    state.value = 'checking'
    reason.value = null
    const result = await checkAi(purpose())
    if (gone) return false
    if ('reason' in result || asked !== signature()) {
      state.value = 'idle'
      info.value = null
      if ('reason' in result) reason.value = result.reason
      return false
    }
    // 目安を出したあとに、設定（モデルなど）が変わっていないか
    const same = confirmed !== null && JSON.stringify(confirmed) === JSON.stringify(result.info)
    info.value = result.info
    state.value = 'confirm'
    if (!same) shownAt = performance.now()
    return same
  }

  // 1回目。目安を出す
  async function press() {
    if (state.value === 'idle') await check(null)
  }

  // 2回目。頼む
  async function confirm() {
    if (state.value !== 'confirm' || performance.now() - shownAt < READ_MS) return
    if (!(await check(info.value))) return
    state.value = 'running'
    const failed = await run().catch(() => CANNOT_CONNECT)
    reason.value = failed
    info.value = null
    state.value = 'idle'
  }

  function cancel() {
    if (state.value !== 'confirm') return
    state.value = 'idle'
    info.value = null
  }

  // 中身を直したら、目安も前の失敗の理由も、もう合わない
  watch(signature, () => {
    if (state.value === 'running') return
    reason.value = null
    cancel()
  })

  return { state, reason, price, press, confirm, cancel }
}
