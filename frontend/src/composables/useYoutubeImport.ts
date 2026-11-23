import { computed, ref, watch } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { MAX_ASSETS } from '../modules/asset.ts'
import { initialRange, moveRange, type Range } from '../modules/youtube.ts'
import type { YoutubeImportJob, YoutubeInfo } from '../types/api.ts'
import { useAssets } from './useAssets.ts'
import { useJobs } from './useJobs.ts'

const { jobs, addJob } = useJobs()
const { addAsset } = useAssets()

// この画面から依頼した取り込みのジョブ。終わったら素材を選択済みにする。
// 画面を切り替えても見届けられるよう、関数の外に1つだけ持つ
const pendingJobIds = new Set<string>()
// 依頼できたこと・参考に追加したことの知らせ
const notice = ref('')
// 取り込みが終わったあとの知らせ（失敗、または素材の上限で足せなかった）
const importError = ref('')

const runningImports = computed(
  () => jobs.value.filter((job) => job.kind === 'youtube_import' && job.status === 'running').length,
)

watch(jobs, (list) => {
  for (const job of list) {
    if (job.kind !== 'youtube_import' || !pendingJobIds.has(job.id) || job.status === 'running') continue
    pendingJobIds.delete(job.id)
    notice.value = ''
    if (job.status === 'failed') {
      importError.value = `「${job.title}」を取り込めませんでした: ${job.error ?? '理由は不明です'}`
    } else if (job.asset && !addAsset(job.asset)) {
      importError.value = `「${job.title}」は取り込めましたが、素材が${MAX_ASSETS}点あるので参考に追加できませんでした。どれかを外してから、タスクのページでこのタスクを開き「参考に追加する」を押してください。`
    } else {
      notice.value = `「${job.title}」を参考に追加しました。`
    }
  }
})

// YouTube の URL を読み込み、範囲を決めて取り込みを依頼する
export function useYoutubeImport() {
  const url = ref('')
  const info = ref<YoutubeInfo | null>(null)
  const range = ref<Range>({ start: 0, end: 0 })
  const loading = ref(false)
  const starting = ref(false)
  const error = ref('')

  // URL の動画の情報を取り、範囲を初期値にする
  async function load() {
    error.value = ''
    notice.value = ''
    importError.value = ''
    if (!url.value.trim()) {
      error.value = 'YouTubeの動画のURLを入力してください。'
      return
    }
    loading.value = true
    try {
      const res = await fetch(`/api/assets/youtube/info?url=${encodeURIComponent(url.value.trim())}`)
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        info.value = null
        error.value = errorMessage(body, res.status, '動画の情報')
        return
      }
      info.value = body as YoutubeInfo
      range.value = initialRange(info.value.duration_seconds)
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      loading.value = false
    }
  }

  // つまみを動かした。もう一方のつまみは、範囲が1〜60秒に収まるよう押される
  function move(handle: 'start' | 'end', seconds: number) {
    if (!info.value) return
    // 0.1秒単位にそろえてから収めるので、送るときに丸めても60秒を超えない
    range.value = moveRange(range.value, handle, round(seconds), info.value.duration_seconds)
  }

  // 範囲の取り込みを依頼する。依頼できたら入力を空に戻す（取り込みは裏で進む）
  async function submit() {
    if (!info.value) return
    error.value = ''
    importError.value = ''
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
        error.value = errorMessage(body, res.status, '取り込み')
        return
      }
      const job = body as YoutubeImportJob
      pendingJobIds.add(job.id)
      // 作成の画面にいたまま進められるよう、タスクの画面は開かない
      addJob(job, { open: false })
      notice.value = `「${info.value.title}」の取り込みを始めました。終わると参考に追加されます（進み具合はタスクのページで見られます）。`
      url.value = ''
      info.value = null
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      starting.value = false
    }
  }

  // 別の動画を選び直す
  function reset() {
    info.value = null
    error.value = ''
  }

  return { url, info, range, loading, starting, error, notice, importError, runningImports, load, move, submit, reset }
}

// 秒数を0.1秒単位にそろえる（つまみの刻みと同じ）
function round(seconds: number): number {
  return Math.round(seconds * 10) / 10
}
