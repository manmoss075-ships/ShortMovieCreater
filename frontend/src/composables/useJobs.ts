import { computed, ref } from 'vue'
import { countRunning, upsertJob } from '../modules/job.ts'
import type { Job } from '../types/api.ts'
import { useNavigation } from './useNavigation.ts'

// 実行中のタスクがある間、状態を聞きに行く間隔（ミリ秒）
const POLL_INTERVAL_MS = 2000

// タスクの一覧（動画の作成・修正、YouTubeからの取り込み、縦型レイアウト）と、いま開いているタスク。
// タスクのページ・各フォームで同じものを見るので、関数の外に1つだけ持つ
const jobs = ref<Job[]>([])
const selectedJobId = ref<string | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
const { go } = useNavigation()

const selectedJob = computed(() => jobs.value.find((job) => job.id === selectedJobId.value) ?? null)
const runningCount = computed(() => countRunning(jobs.value))

// バックエンドからタスクの一覧を取り直す。実行中のものがあれば、少し後にもう一度取り直す
async function refresh() {
  clearTimeout(timer)
  try {
    const res = await fetch('/api/jobs')
    if (res.ok) jobs.value = (await res.json()) as Job[]
  } catch {
    // つながらない間は前の一覧を出したままにして、次の回でまた試す
  }
  if (runningCount.value > 0) timer = setTimeout(refresh, POLL_INTERVAL_MS)
}

// 依頼したばかりのタスクを一覧に足し、タスクのページでそのタスクを開く。
// タスクを始めたあと（進み具合と結果の扱い）は、どの種類もタスクの画面が受け持つ
function addJob(job: Job) {
  jobs.value = upsertJob(jobs.value, job)
  openJob(job.id)
  void refresh()
}

// タスクのページで、そのタスクを開く
function openJob(id: string) {
  selectedJobId.value = id
  go('tasks')
}

// 作成のページに戻る
function openCreate() {
  go('create')
}

// タスクの一覧と、画面の切り替え
export function useJobs() {
  return { jobs, selectedJobId, selectedJob, runningCount, refresh, addJob, openJob, openCreate }
}
