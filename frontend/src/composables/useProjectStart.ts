import { ref } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { assetName } from '../modules/asset.ts'
import { audioClipOf, videoClipOf } from '../modules/movie.ts'
import type { MovieEdit } from '../modules/movieEdit.ts'
import { emptyEdit, projectInputOf } from '../modules/project.ts'
import { videoName } from '../modules/video.ts'
import type { Asset, Video } from '../types/api.ts'
import { useLocale } from './useLocale.ts'
import { measure, useMovieEditor } from './useMovieEditor.ts'
import { useProjectEditor } from './useProjectEditor.ts'
import { createProject, reasonOf } from './useProjects.ts'

// 新しい作品の始め方。どの画面から始めても同じものを使うので、関数の外に1つだけ持つ

// 作品を作っている途中か（続けて押して、同じ作品を2つ作らないように）と、できなかった理由
const creating = ref(false)
const startError = ref<string | Localized | null>(null)

const { t } = useLocale()
const { openId, phase, openProject } = useProjectEditor()
const { addAsset } = useMovieEditor()

// 素材を、まるごと1つのクリップにして足した編集の状態。長さを読めなければ、足さずに返す。
// 編集の画面を開かずに作品を作るときに使う（開いているなら addAsset）
async function withAsset(edit: MovieEdit, asset: Asset): Promise<MovieEdit> {
  const base = { assetId: asset.id, url: asset.url, title: t(assetName(asset)) }
  if (asset.kind === 'image') {
    return { ...edit, videoClips: [...edit.videoClips, videoClipOf({ type: 'asset', ...base, kind: 'image', sourceSeconds: null })] }
  }
  const measured = await measure(asset.url, asset.kind)
  if (!measured) return edit
  const sourceSeconds = measured.seconds
  if (asset.kind === 'audio') return { ...edit, audioClips: [...edit.audioClips, audioClipOf({ ...base, sourceSeconds }, 0)] }
  return { ...edit, videoClips: [...edit.videoClips, videoClipOf({ type: 'asset', ...base, kind: 'video', sourceSeconds })] }
}

// 作品を作り、そのIDを返す。できなければ、理由を出して null
async function create(edit: MovieEdit): Promise<string | null> {
  try {
    return (await createProject(projectInputOf(edit))).id
  } catch (caught) {
    startError.value = reasonOf(caught)
    return null
  }
}

// 作った動画から新しい作品を作って開く。向きは、その動画に合わせる
async function startFromVideo(video: Video) {
  if (creating.value) return
  creating.value = true
  startError.value = null
  try {
    const seconds = (await measure(video.url, 'video'))?.seconds ?? video.duration_seconds
    const title = videoName(video)
    const clip = videoClipOf({ type: 'video', videoId: video.id, url: video.url, title, sourceSeconds: seconds })
    const id = await create({ ...emptyEdit(title), orientation: video.orientation, videoClips: [clip] })
    if (id !== null) void openProject(id)
  } finally {
    creating.value = false
  }
}

// 音声の素材（ナレーション）を、開いている作品の再生位置に置く。開いている作品が無ければ、新しい作品にする
async function useAudio(asset: Asset) {
  if (creating.value) return
  creating.value = true
  startError.value = null
  try {
    if (openId.value !== null && phase.value === 'ready') {
      if (await openProject(openId.value)) await addAsset(asset)
      return
    }
    const id = await create(await withAsset(emptyEdit(t(assetName(asset))), asset))
    if (id !== null) void openProject(id)
  } finally {
    creating.value = false
  }
}

export function useProjectStart() {
  return { creating, startError, startFromVideo, useAudio }
}
