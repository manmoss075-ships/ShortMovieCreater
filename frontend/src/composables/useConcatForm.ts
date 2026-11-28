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
import { useLocale } from './useLocale.ts'
import { useNavigation } from './useNavigation.ts'

const CANNOT_CONNECT = { en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' }

// 動画をつなげるフォームの状態。ほかのタスクを見に行っても選んだ並びが残るよう、関数の外に1つだけ持つ
const items = ref<ConcatItem[]>([])
const title = ref('')
const transition = ref<ConcatTransition>('none')
const loading = ref(false)
const error = ref('')
let nextKey = 0

const { jobs, addJob } = useJobs()
const { go } = useNavigation()
const { t } = useLocale()

const candidates = computed(() => concatCandidates(jobs.value))
// 画面にそのまま出せるよう、今の言語の文にしておく。問題が無ければ空
const problem = computed(() => {
  const found = concatProblem(items.value.length)
  return found ? t(found) : ''
})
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
      error.value = t(errorMessage(body, res.status, { en: 'Merging the videos', ja: '動画のつなぎ合わせ' }))
      return
    }
    items.value = []
    title.value = ''
    addJob(body as ConcatJob)
  } catch {
    error.value = t(CANNOT_CONNECT)
  } finally {
    loading.value = false
  }
}

// 作ってある動画を1本につなげるフォーム
export function useConcatForm() {
  return { items, title, transition, loading, error, candidates, problem, full, add, addAndOpen, remove, move, submit }
}
