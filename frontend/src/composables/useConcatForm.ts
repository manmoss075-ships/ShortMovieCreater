import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import {
  type ConcatCandidate,
  type ConcatItem,
  concatCandidates,
  concatProblem,
  MAX_CONCAT_VIDEOS,
  moveItem,
} from '../modules/concat.ts'
import type { ConcatJob, ConcatTransition } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useNavigation } from './useNavigation.ts'

// 動画をつなげるフォームの状態。ほかのタスクを見に行っても選んだ並びが残るよう、関数の外に1つだけ持つ
const items = ref<ConcatItem[]>([])
const title = ref('')
const transition = ref<ConcatTransition>('none')
const loading = ref(false)
const error = ref('')
let nextKey = 0

const { jobs, addJob } = useJobs()
const { go } = useNavigation()

const candidates = computed(() => concatCandidates(jobs.value))
const problem = computed(() => concatProblem(items.value.length))
const full = computed(() => items.value.length >= MAX_CONCAT_VIDEOS)

// つなげる並びの最後に足す
function add(candidate: ConcatCandidate) {
  if (full.value) return
  items.value = [...items.value, { key: nextKey++, title: candidate.title, video: candidate.video }]
}

// タスクの画面から、その動画を並びに足して、「動画をつなげる」のタブを開く
function addAndOpen(candidate: ConcatCandidate) {
  add(candidate)
  go('concat')
}

function remove(index: number) {
  items.value = items.value.filter((_, i) => i !== index)
}

function move(index: number, delta: number) {
  items.value = moveItem(items.value, index, delta)
}

// つなげるのを依頼する。依頼できたら並びを空にし、新しいタスクを開く
async function submit() {
  if (problem.value) return
  loading.value = true
  error.value = ''
  try {
    const res = await fetch('/api/videos/concat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        video_ids: items.value.map((item) => item.video.id),
        title: title.value,
        transition: transition.value,
      }),
    })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      error.value = errorMessage(body, res.status, '動画のつなぎ合わせ')
      return
    }
    items.value = []
    title.value = ''
    addJob(body as ConcatJob)
  } catch {
    error.value = 'バックエンドに接続できません。'
  } finally {
    loading.value = false
  }
}

// 作ってある動画を1本につなげるフォーム
export function useConcatForm() {
  return { items, title, transition, loading, error, candidates, problem, full, add, addAndOpen, remove, move, submit }
}
