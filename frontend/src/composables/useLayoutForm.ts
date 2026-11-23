import { computed, ref, watch } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { stylesProblem } from '../modules/layoutStyle.ts'
import type { LayoutJob, TextStyles } from '../types/api.ts'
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

  // 「字幕を細かく設定」。切れているときは backend/layout.toml の見た目のまま作る
  const detailed = ref(false)
  // 細かく設定した見た目。はじめてトグルを入れたときに、layout.toml の値で埋める
  const styles = ref<TextStyles | null>(null)
  const loadingStyles = ref(false)
  const problem = computed(() => (detailed.value && styles.value ? stylesProblem(styles.value) : ''))

  // layout.toml の今の値を読み、細かい設定の入力をその値に戻す
  async function resetStyles() {
    loadingStyles.value = true
    error.value = ''
    try {
      const res = await fetch('/api/videos/layouts/styles')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '字幕の設定')
        detailed.value = false
        return
      }
      styles.value = body as TextStyles
    } catch {
      error.value = 'バックエンドに接続できません。'
      detailed.value = false
    } finally {
      loadingStyles.value = false
    }
  }

  watch(detailed, (on) => {
    if (on && styles.value === null) void resetStyles()
  })

  async function submit() {
    if (problem.value) return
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
          // トグルが切れていれば送らず、layout.toml の見た目に任せる
          styles: detailed.value ? styles.value : null,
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

  return {
    title,
    artist,
    bottomText,
    loading,
    error,
    detailed,
    styles,
    loadingStyles,
    problem,
    resetStyles,
    submit,
  }
}
