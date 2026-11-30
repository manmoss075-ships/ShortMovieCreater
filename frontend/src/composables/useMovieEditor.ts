import { computed, ref } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { assetName } from '../modules/asset.ts'
import { type ConcatCandidate, concatCandidates } from '../modules/concat.ts'
import {
  type AudioClip,
  audioClipOf,
  clamp,
  DEFAULT_PX_PER_SECOND,
  MAX_MOVIE_AUDIO_CLIPS,
  MAX_MOVIE_VIDEO_CLIPS,
  MAX_PX_PER_SECOND,
  MIN_PX_PER_SECOND,
  type MovieOrientation,
  movieProblem,
  movieRequestBody,
  moveToSlot,
  splitVideoClip,
  type VideoClip,
  videoAt,
  videoClipOf,
  videoTotal,
  ZOOM_FACTOR,
} from '../modules/movie.ts'
import type { Asset, BeatSummary, MovieJob } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'
import { BeatLoadError, renderSavedBeat } from './useOverlayAudio.ts'

const CANNOT_CONNECT = { en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' }

// Movie の画面の状態。ほかの画面を見に行っても組んだタイムラインが残るよう、関数の外に1つだけ持つ
const videoClips = ref<VideoClip[]>([])
const audioClips = ref<AudioClip[]>([])
const title = ref('')
const orientation = ref<MovieOrientation>('horizontal')
// 映像のトラックの動画の、もとの音の音量の倍率（0〜2）
const originalVolume = ref(1)
// 選んでいるクリップ（映像か音声）の key
const selectedKey = ref<string | null>(null)
// 再生位置（タイムラインの頭からの秒）
const playhead = ref(0)
// 1秒を何 px で描くか
const pxPerSecond = ref(DEFAULT_PX_PER_SECOND)
// 依頼中か・素材を足している途中か
const loading = ref(false)
const busy = ref(false)
const error = ref('')
// 保存したビートの一覧と、素材の一覧を作り直すための数（アップロードするたびに増やす）
const beats = ref<BeatSummary[]>([])
const uploadCount = ref(0)

// 動画・音声のファイルの長さ（秒）を、読み込んで確かめる。読めなければ null
function measure(url: string, kind: 'video' | 'audio'): Promise<number | null> {
  return new Promise((resolve) => {
    const element = document.createElement(kind)
    element.preload = 'metadata'
    element.onloadedmetadata = () => resolve(Number.isFinite(element.duration) ? element.duration : null)
    element.onerror = () => resolve(null)
    element.src = url
  })
}

// タイムラインで動画を組み、1本の動画にするのを依頼する画面
export function useMovieEditor() {
  const { jobs, addJob } = useJobs()
  const { t } = useLocale()

  const total = computed(() => videoTotal(videoClips.value))
  const candidates = computed(() => concatCandidates(jobs.value))
  const problem = computed(() => movieProblem(videoClips.value, audioClips.value))
  const selectedVideo = computed(() => videoClips.value.find((clip) => clip.key === selectedKey.value) ?? null)
  const selectedAudio = computed(() => audioClips.value.find((clip) => clip.key === selectedKey.value) ?? null)

  function videoFull(): boolean {
    if (videoClips.value.length < MAX_MOVIE_VIDEO_CLIPS) return false
    error.value = t({ en: `Up to ${MAX_MOVIE_VIDEO_CLIPS} clips on the video track.`, ja: `映像のトラックに置けるのは${MAX_MOVIE_VIDEO_CLIPS}個までです。` })
    return true
  }

  function audioFull(): boolean {
    if (audioClips.value.length < MAX_MOVIE_AUDIO_CLIPS) return false
    error.value = t({ en: `Up to ${MAX_MOVIE_AUDIO_CLIPS} clips on the audio track.`, ja: `音声のトラックに置けるのは${MAX_MOVIE_AUDIO_CLIPS}個までです。` })
    return true
  }

  function unreadable(name: string) {
    error.value = t({ en: `Could not read the length of ${name}.`, ja: `${name}の長さを読み込めませんでした。` })
  }

  // ---- 足す

  // できあがった動画を、映像のトラックの最後に足す
  async function addCandidate(candidate: ConcatCandidate) {
    error.value = ''
    if (videoFull()) return
    const seconds = (await measure(candidate.video.url, 'video')) ?? candidate.video.duration_seconds
    pushVideo(
      videoClipOf({ type: 'video', videoId: candidate.video.id, url: candidate.video.url, title: candidate.title, sourceSeconds: seconds }),
    )
  }

  // 素材を足す。画像・動画は映像のトラックの最後に、音声は音声のトラックの再生位置に置く
  async function addAsset(asset: Asset) {
    error.value = ''
    const name = t(assetName(asset))
    if (asset.kind === 'image') {
      if (videoFull()) return
      pushVideo(videoClipOf({ type: 'asset', assetId: asset.id, url: asset.url, title: name, kind: 'image', sourceSeconds: null }))
      return
    }
    const seconds = await measure(asset.url, asset.kind)
    if (seconds === null) {
      unreadable(name)
      return
    }
    if (asset.kind === 'video') {
      if (videoFull()) return
      pushVideo(videoClipOf({ type: 'asset', assetId: asset.id, url: asset.url, title: name, kind: 'video', sourceSeconds: seconds }))
      return
    }
    if (audioFull()) return
    const clip = audioClipOf({ assetId: asset.id, url: asset.url, title: name, sourceSeconds: seconds }, playhead.value)
    audioClips.value = [...audioClips.value, clip]
    selectedKey.value = clip.key
  }

  function pushVideo(clip: VideoClip) {
    videoClips.value = [...videoClips.value, clip]
    selectedKey.value = clip.key
  }

  // ファイルを素材として保存する。できなければ error に理由を出して null
  async function saveFile(file: File): Promise<Asset | null> {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/assets', { method: 'POST', body: form })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      error.value = `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the file', ja: 'ファイル' }))}`
      return null
    }
    return body as Asset
  }

  // 画像・動画・音声をアップロードして（素材としても残る）、タイムラインに足す
  async function uploadFiles(files: File[]) {
    error.value = ''
    busy.value = true
    try {
      for (const file of files) {
        const asset = await saveFile(file)
        if (!asset) return
        await addAsset(asset)
      }
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      busy.value = false
      uploadCount.value++
    }
  }

  // Beat Editor で保存したビートの一覧を読む
  async function loadBeats() {
    try {
      const res = await fetch('/api/beats')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Loading the saved beats', ja: '保存したビートの一覧' }))
        return
      }
      beats.value = body as BeatSummary[]
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  // 保存したビートのアレンジ全体を1回分だけ WAV に書き出し、音声の素材として保存して、再生位置に置く
  async function addBeat(beatId: string) {
    error.value = ''
    if (audioFull()) return
    busy.value = true
    try {
      const file = await renderSavedBeat(beatId, () => ({ mode: 'repeat', times: 1 }))
      const asset = await saveFile(file)
      if (!asset) return
      uploadCount.value++
      await addAsset(asset)
    } catch (caught) {
      error.value =
        caught instanceof BeatLoadError
          ? t(caught.reason)
          : t({
              en: 'Could not turn the beat into audio. Check that the backend is running and try again.',
              ja: 'ビートを音声にできませんでした。バックエンドが動いているか確かめて、もう一度試してください。',
            })
    } finally {
      busy.value = false
    }
  }

  // ---- 直す

  function select(key: string | null) {
    selectedKey.value = key
  }

  // key のクリップを、change で直したものに入れ替える
  function updateVideo(key: string, change: (clip: VideoClip) => VideoClip) {
    videoClips.value = videoClips.value.map((clip) => (clip.key === key ? change(clip) : clip))
  }

  function updateAudio(key: string, change: (clip: AudioClip) => AudioClip) {
    audioClips.value = audioClips.value.map((clip) => (clip.key === key ? change(clip) : clip))
  }

  // 映像のトラックの from 番目を、境目 slot へ動かす
  function moveVideo(from: number, slot: number) {
    videoClips.value = moveToSlot(videoClips.value, from, slot)
  }

  function remove(key: string) {
    videoClips.value = videoClips.value.filter((clip) => clip.key !== key)
    audioClips.value = audioClips.value.filter((clip) => clip.key !== key)
    if (selectedKey.value === key) selectedKey.value = null
  }

  // 映像のトラックの、再生位置にかかっているクリップを、再生位置で2つに分ける
  function splitAtPlayhead() {
    const found = videoAt(videoClips.value, playhead.value)
    if (!found) return
    const clip = videoClips.value[found.index]
    const parts = clip ? splitVideoClip(clip, found.offset) : null
    if (!parts) return
    const next = [...videoClips.value]
    next.splice(found.index, 1, ...parts)
    videoClips.value = next
    selectedKey.value = parts[1].key
  }

  function seek(seconds: number) {
    playhead.value = clamp(seconds, 0, Math.max(total.value, ...audioClips.value.map((clip) => clip.at + clip.seconds), 0))
  }

  function zoom(steps: number) {
    pxPerSecond.value = clamp(pxPerSecond.value * ZOOM_FACTOR ** steps, MIN_PX_PER_SECOND, MAX_PX_PER_SECOND)
  }

  // ---- 依頼

  // 1本の動画にするのを依頼する。依頼できたらタスクの画面に移る（組んだタイムラインは残す）
  async function submit() {
    if (problem.value) return
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/movies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          movieRequestBody(title.value, orientation.value, originalVolume.value, videoClips.value, audioClips.value),
        ),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Making the movie', ja: '動画の作成' }))
        return
      }
      addJob(body as MovieJob)
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      loading.value = false
    }
  }

  // タイムラインを空にする
  function clearAll() {
    videoClips.value = []
    audioClips.value = []
    selectedKey.value = null
    playhead.value = 0
  }

  return {
    videoClips,
    audioClips,
    title,
    orientation,
    originalVolume,
    selectedKey,
    selectedVideo,
    selectedAudio,
    playhead,
    pxPerSecond,
    loading,
    busy,
    error,
    beats,
    uploadCount,
    total,
    candidates,
    problem,
    addCandidate,
    addAsset,
    uploadFiles,
    loadBeats,
    addBeat,
    select,
    updateVideo,
    updateAudio,
    moveVideo,
    remove,
    splitAtPlayhead,
    seek,
    zoom,
    submit,
    clearAll,
  }
}
