import { computed, ref } from 'vue'
import { countRunning, upsertJob } from '../modules/job.ts'
import type { VideoJob } from '../types/api.ts'

// 実行中のタスクがある間、状態を聞きに行く間隔（ミリ秒）
const POLL_INTERVAL_MS = 2000

// タスクの一覧と、いま開いているタスク。
// 左のタスク欄・動画のフォーム・タスクの画面で同じものを見るので、関数の外に1つだけ持つ
const jobs = ref<VideoJob[]>([])
const selectedJobId = ref<string | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

const selectedJob = computed(() => jobs.value.find((job) => job.id === selectedJobId.value) ?? null)
const runningCount = computed(() => countRunning(jobs.value))

// バックエンドからタスクの一覧を取り直す。実行中のものがあれば、少し後にもう一度取り直す
async function refresh() {
  clearTimeout(timer)
  try {
    const res = await fetch('/api/videos/jobs')
    if (res.ok) jobs.value = (await res.json()) as VideoJob[]
  } catch {
    // つながらない間は前の一覧を出したままにして、次の回でまた試す
  }
  if (runningCount.value > 0) timer = setTimeout(refresh, POLL_INTERVAL_MS)
}

// 依頼したばかりのタスクを一覧に足して、その画面を開く
function addJob(job: VideoJob) {
  jobs.value = upsertJob(jobs.value, job)
  selectedJobId.value = job.id
  void refresh()
}

function openJob(id: string) {
  selectedJobId.value = id
}

// タスクの画面を閉じて、作成の画面に戻る
function openCreate() {
  selectedJobId.value = null
}

// 動画を作るタスクの一覧と、画面の切り替え
export function useVideoJobs() {
  return { jobs, selectedJobId, selectedJob, runningCount, refresh, addJob, openJob, openCreate }
}
