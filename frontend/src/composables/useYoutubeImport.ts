import { ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { initialRange, moveRange, type Range } from '../modules/youtube.ts'
import type { YoutubeImportJob, YoutubeInfo } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'

const { addJob } = useJobs()
const { t } = useLocale()

// YouTube の URL を読み込み、範囲を決めて取り込みを依頼する。
// 始まったタスクは started に渡す。渡さなければタスクの画面を開き、依頼したあと（進み具合、できた素材、縦型にすること）を任せる
export function useYoutubeImport(started: (job: YoutubeImportJob) => void = addJob) {
  const url = ref('')
  const info = ref<YoutubeInfo | null>(null)
  const range = ref<Range>({ start: 0, end: 0 })
  const loading = ref(false)
  const starting = ref(false)
  const error = ref('')

  // URL の動画の情報を取り、範囲を初期値にする
  async function load() {
    error.value = ''
    if (!url.value.trim()) {
      error.value = t({ en: 'Enter the URL of a YouTube video.', ja: 'YouTubeの動画のURLを入力してください。' })
      return
    }
    loading.value = true
    try {
      const res = await fetch(`/api/assets/youtube/info?url=${encodeURIComponent(url.value.trim())}`)
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        info.value = null
        error.value = t(errorMessage(body, res.status, { en: 'Loading the video info', ja: '動画の情報' }))
        return
      }
      info.value = body as YoutubeInfo
      range.value = initialRange(info.value.duration_seconds)
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      loading.value = false
    }
  }

  // つまみを動かした。もう一方のつまみは、範囲が1〜90秒に収まるよう押される
  function move(handle: 'start' | 'end', seconds: number) {
    if (!info.value) return
    // 0.1秒単位にそろえてから収めるので、送るときに丸めても90秒を超えない
    range.value = moveRange(range.value, handle, round(seconds), info.value.duration_seconds)
  }

  // 範囲の取り込みを依頼する。依頼できたら入力を空に戻し、始まったタスクを渡す
  async function submit() {
    if (!info.value) return
    error.value = ''
    starting.value = true
    try {
      const res = await fetch('/api/assets/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: info.value.url,
          start_seconds: range.value.start,
          end_seconds: range.value.end,
        }),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Importing', ja: '取り込み' }))
        return
      }
      url.value = ''
      info.value = null
      started(body as YoutubeImportJob)
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      starting.value = false
    }
  }

  // 取り込まずにやめて、URL を入れる前に戻す（動画を間違えたとき）
  function cancel() {
    url.value = ''
    info.value = null
    error.value = ''
  }

  return { url, info, range, loading, starting, error, load, move, submit, cancel }
}

// 秒数を0.1秒単位にそろえる（つまみの刻みと同じ）
function round(seconds: number): number {
  return Math.round(seconds * 10) / 10
}
