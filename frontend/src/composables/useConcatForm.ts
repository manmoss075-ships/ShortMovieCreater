import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { assetName } from '../modules/asset.ts'
import {
  assetItem,
  type ConcatCandidate,
  type ConcatItem,
  concatCandidates,
  concatClips,
  concatProblem,
  MAX_CONCAT_VIDEOS,
  moveItem,
} from '../modules/concat.ts'
import type { Asset, ConcatJob, ConcatTransition } from '../types/api.ts'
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
// 重ねる音声（素材の音声）と、その重ね方。音量は %（100 でそのまま）
const audio = ref<Asset | null>(null)
const audioVolume = ref(100)
const keepOriginalAudio = ref(true)
const loopAudio = ref(false)
// 素材のアップロード中か。アップロードした素材を一覧に出すため、終わるたびに増やす
const uploading = ref(false)
const uploadCount = ref(0)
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
  items.value = [...items.value, { key: nextKey++, type: 'video', title: candidate.title, video: candidate.video }]
}

// 素材の画像・動画を、つなげる並びの最後に足す
function addAsset(asset: Asset) {
  if (full.value || asset.kind === 'audio') return
  items.value = [...items.value, assetItem(nextKey++, asset, t(assetName(asset)))]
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

// 画像を出す長さ（秒）を変える
function setImageSeconds(index: number, seconds: number) {
  items.value = items.value.map((item, i) => (i === index && item.type === 'asset' ? { ...item, imageSeconds: seconds } : item))
}

// ファイルを素材としてアップロードする。できなければ error に理由を出して null
async function upload(file: File): Promise<Asset | null> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch('/api/assets', { method: 'POST', body: form })
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    error.value = `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the asset', ja: '素材' }))}`
    return null
  }
  return body as Asset
}

// 画像・動画をアップロードして、つなげる並びの最後に足す（素材としても残る）
async function uploadClips(files: File[]) {
  error.value = ''
  uploading.value = true
  try {
    for (const file of files) {
      if (full.value) {
        error.value = t({ en: `You can merge up to ${MAX_CONCAT_VIDEOS} at a time.`, ja: `一度につなげられるのは${MAX_CONCAT_VIDEOS}本までです。` })
        return
      }
      const asset = await upload(file)
      if (!asset) return
      if (asset.kind === 'audio') {
        // 音声は並びには入れられないので、重ねる音声にする
        audio.value = asset
      } else {
        addAsset(asset)
      }
    }
  } catch {
    error.value = t(CANNOT_CONNECT)
  } finally {
    uploading.value = false
    uploadCount.value++
  }
}

// 音声をアップロードして、重ねる音声にする（素材としても残る）
async function uploadAudio(file: File) {
  error.value = ''
  uploading.value = true
  try {
    const asset = await upload(file)
    if (!asset) return
    if (asset.kind !== 'audio') {
      error.value = t({ en: `${file.name}: Choose an audio file.`, ja: `${file.name}: 音声のファイルを選んでください。` })
      return
    }
    audio.value = asset
  } catch {
    error.value = t(CANNOT_CONNECT)
  } finally {
    uploading.value = false
    uploadCount.value++
  }
}

function chooseAudio(asset: Asset) {
  if (asset.kind === 'audio') audio.value = asset
}

function clearAudio() {
  audio.value = null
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
        clips: concatClips(items.value),
        title: title.value,
        transition: transition.value,
        audio: audio.value
          ? {
              asset_id: audio.value.id,
              volume: audioVolume.value / 100,
              keep_original: keepOriginalAudio.value,
              loop: loopAudio.value,
            }
          : null,
      }),
    })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      error.value = t(errorMessage(body, res.status, { en: 'Merging the videos', ja: '動画のつなぎ合わせ' }))
      return
    }
    items.value = []
    title.value = ''
    audio.value = null
    addJob(body as ConcatJob)
  } catch {
    error.value = t(CANNOT_CONNECT)
  } finally {
    loading.value = false
  }
}

// 作ってある動画や素材の画像・動画を1本につなげ、音声を重ねるフォーム
export function useConcatForm() {
  return {
    items,
    title,
    transition,
    loading,
    error,
    candidates,
    problem,
    full,
    audio,
    audioVolume,
    keepOriginalAudio,
    loopAudio,
    uploading,
    uploadCount,
    add,
    addAsset,
    addAndOpen,
    remove,
    move,
    setImageSeconds,
    uploadClips,
    uploadAudio,
    chooseAudio,
    clearAudio,
    submit,
  }
}
