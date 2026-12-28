import { computed, ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { upsertJob } from '../modules/job.ts'
import type { Job } from '../types/api.ts'
import { useLocale } from './useLocale.ts'

// 実行中のものがある間、状態を聞きに行く間隔（ミリ秒）
const POLL_INTERVAL_MS = 2000

// 時間のかかる処理（AIの動画・読み上げ、YouTubeからの取り込み、書き出しなど）の一覧。新しい順。
// 頼んだ画面と通知のベルで同じものを見るので、関数の外に1つだけ持つ
const jobs = ref<Job[]>([])
const running = computed(() => jobs.value.filter((job) => job.status === 'running'))
let timer: ReturnType<typeof setTimeout> | undefined
const { t } = useLocale()

// 一覧を取り直す。実行中のものがあれば、少し後にもう一度取り直す
async function refresh() {
  clearTimeout(timer)
  try {
    const res = await fetch('/api/jobs')
    if (res.ok) jobs.value = (await res.json()) as Job[]
  } catch {
    // つながらない間は前の一覧を出したままにして、次の回でまた試す
  }
  clearTimeout(timer)
  if (running.value.length > 0) timer = setTimeout(refresh, POLL_INTERVAL_MS)
}

// 頼んだばかりのものを一覧に足し、終わるまで状態を聞きに行く
function trackJob(job: Job) {
  jobs.value = upsertJob(jobs.value, job)
  void refresh()
}

// やめられなかったときの理由
const removeError = ref('')

// 一覧から消す。実行中なら、途中でやめる。できた動画や素材のファイルは残る。消せたら true
async function removeJob(id: string): Promise<boolean> {
  removeError.value = ''
  try {
    const res = await fetch(`/api/jobs/${id}`, { method: 'DELETE' })
    // 404 は、もう無い（アプリを起動し直した、ほかの画面で消した）ということなので、消せたものとして扱う
    if (!res.ok && res.status !== 404) {
      const body: unknown = await res.json().catch(() => null)
      removeError.value = t(errorMessage(body, res.status, { en: 'Stopping it', ja: '取り消しの結果' }))
      return false
    }
    jobs.value = jobs.value.filter((job) => job.id !== id)
    return true
  } catch {
    removeError.value = t(CANNOT_CONNECT)
    return false
  }
}

export function useJobs() {
  return { jobs, running, removeError, refresh, trackJob, removeJob }
}
