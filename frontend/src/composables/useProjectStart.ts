import { computed, ref, toRaw, watch } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { assetName } from '../modules/asset.ts'
import { audioClipOf, videoClipOf } from '../modules/movie.ts'
import type { MovieEdit } from '../modules/movieEdit.ts'
import { emptyEdit, projectInputOf, titleOfFile } from '../modules/project.ts'
import { emptyDetails } from '../modules/scenarioExample.ts'
import { newProjectScript, type ProjectScript, savedAi } from '../modules/projectAi.ts'
import { videoName } from '../modules/video.ts'
import type { Asset, SavedScript, Video, YoutubeImportJob } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'
import { measure, uploadAsset, useMovieEditor } from './useMovieEditor.ts'
import { useNavigation } from './useNavigation.ts'
import { checkAi } from './useAiConfirm.ts'
import { useProjectEditor } from './useProjectEditor.ts'
import { useProjectScript } from './useProjectScript.ts'
import { createProject, reasonOf } from './useProjects.ts'
import { useSavedScripts } from './useSavedScripts.ts'

// 新しい作品の始め方。どの画面から始めても同じものを使うので、関数の外に1つだけ持つ

// 作品を作っている途中か（続けて押して、同じ作品を2つ作らないように）と、できなかった理由
const creating = ref(false)
const startError = ref<string | Localized | null>(null)

const { t } = useLocale()
const { openId, phase, openProject } = useProjectEditor()
const { addAsset, error: editorError } = useMovieEditor()
const { jobs, trackJob, removeJob } = useJobs()
const { tab } = useNavigation()
const { autoConfirm, lostReferences } = useProjectScript()
const { assetsOf } = useSavedScripts()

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
async function create(edit: MovieEdit, script: ProjectScript | null = null): Promise<string | null> {
  try {
    return (await createProject({ ...projectInputOf(edit), ...savedAi({ script, waits: [] }, edit) })).id
  } catch (caught) {
    startError.value = reasonOf(caught)
    return null
  }
}

// ---- ファイルから

// アップロードしている途中なら、何個中の何個目か
const uploading = ref<{ current: number; total: number } | null>(null)

// ファイルを素材として保存し、作品を作って開く。長い動画は、編集の画面で使うところを選んでもらう。
// アップロードを待つ間にほかの画面へ移っていたら、画面は動かさず、まるごと使った作品にして一覧に足す
async function startFromFiles(files: File[]) {
  if (creating.value || files.length === 0) return
  creating.value = true
  startError.value = null
  const assets: Asset[] = []
  const problems: string[] = []
  let opened = false
  try {
    for (const [index, file] of files.entries()) {
      uploading.value = { current: index + 1, total: files.length }
      const result = await uploadAsset(file)
      if ('asset' in result) assets.push(result.asset)
      else problems.push(result.problem)
    }
    if (problems.length > 0) startError.value = problems.join('\n')
    const first = assets[0]
    if (!first) return
    let edit = emptyEdit(titleOfFile(first.filename) || t(assetName(first)))
    if (tab.value !== 'projects') {
      for (const asset of assets) edit = await withAsset(edit, asset)
      await create(edit)
      return
    }
    const id = await create(edit)
    if (id === null || !(await openProject(id))) return
    // 使うところを選ぶのを待つ間も、一覧に戻って次の作品を作れるようにする
    uploading.value = null
    creating.value = false
    opened = true
    for (const asset of assets) {
      // 使うところを選んでいる間などに別の作品を開いたら、そちらには足さない
      if (openId.value !== id) return
      await addAsset(asset)
    }
    // 保存できなかったファイルの理由は、移った先の画面にも出す
    if (problems.length > 0 && openId.value === id && !editorError.value) editorError.value = problems.join('\n')
  } finally {
    // 作品を開いたあとは、もう次の作品を作り始めているかもしれない
    if (!opened) {
      uploading.value = null
      creating.value = false
    }
  }
}

// ---- YouTube から

// 取り込み終わったら作品にするタスク。画面を閉じると忘れるが、取り込んだ動画は素材に残る
const importIds = ref<string[]>([])
// 一覧に「取り込み中」のカードで出すタスク。失敗したものは、理由を見て閉じるまで残す
const imports = computed(() => jobs.value.filter((job): job is YoutubeImportJob => job.kind === 'youtube_import' && importIds.value.includes(job.id)))

function startFromImport(job: YoutubeImportJob) {
  importIds.value = [...importIds.value, job.id]
  trackJob(job)
}

// 取り込みをやめる・失敗したカードを閉じる
async function dismissImport(id: string) {
  await removeJob(id)
  // やめられなかった（つながらないなど）なら、カードを残す
  if (jobs.value.some((job) => job.id === id)) return
  importIds.value = importIds.value.filter((item) => item !== id)
}

watch(imports, async (list) => {
  for (const { id, asset } of list) {
    if (!asset) continue
    // 2回作らないよう、作る前に外す
    importIds.value = importIds.value.filter((item) => item !== id)
    await create(await withAsset(emptyEdit(t(assetName(asset))), asset))
  }
})

// ---- AI から

// 書いた文から付ける、作品の名前の長さ
const THEME_TITLE_LENGTH = 40

// 書いた文から、作品を作って開き、右の欄で台本を作る前の確かめ（料金の目安）を出す。ここではまだAIを呼ばない。
// APIキーが無ければ、作品を作らずに、その場で入れる場所を伝える。始められたら true
async function startWithAi(theme: string): Promise<boolean> {
  if (creating.value) return false
  creating.value = true
  startError.value = null
  try {
    const checked = await checkAi('script')
    if ('reason' in checked) {
      startError.value = checked.reason
      return false
    }
    const edit = emptyEdit(theme.replace(/\s+/g, ' ').slice(0, THEME_TITLE_LENGTH))
    const id = await create(edit, newProjectScript(theme, edit.orientation))
    if (id === null) return false
    autoConfirm.value = id
    // 待つ間にほかの画面へ移っていたら、画面は動かさない
    if (tab.value === 'projects') void openProject(id)
    return true
  } finally {
    creating.value = false
  }
}

// 保存してある台本から、作品を作って開く。作ったときの条件・向き・参考素材も引き継ぐ。AIは呼ばない
async function startWithScript(saved: SavedScript) {
  if (creating.value) return
  creating.value = true
  startError.value = null
  try {
    const found = await assetsOf(saved.asset_ids).catch(() => null)
    if (!found) {
      startError.value = { en: 'Could not load the references of this script.', ja: 'この台本の参考素材を読み込めませんでした。' }
      return
    }
    const title = saved.script.title || saved.theme.replace(/\s+/g, ' ').slice(0, THEME_TITLE_LENGTH)
    const id = await create(
      { ...emptyEdit(title), orientation: saved.orientation },
      {
        ...newProjectScript(saved.theme, saved.orientation),
        durationSeconds: saved.duration_seconds,
        instructions: saved.instructions,
        // 前に保存した台本には無い項目があるので、空の項目で埋める
        details: { ...emptyDetails(), ...saved.details },
        assets: found.assets,
        script: structuredClone(toRaw(saved.script)),
      },
    )
    if (id === null) return
    lostReferences.value = found.missing > 0 ? { projectId: id, count: found.missing } : null
    if (tab.value === 'projects') void openProject(id)
  } finally {
    creating.value = false
  }
}

// ---- 作ったものから

// 素材から新しい作品を作って開く。長い動画は、編集の画面で使うところを選んでもらう
async function startFromAsset(asset: Asset) {
  if (creating.value) return
  creating.value = true
  startError.value = null
  let opened = false
  try {
    const id = await create(emptyEdit(t(assetName(asset))))
    opened = id !== null && (await openProject(id))
  } finally {
    creating.value = false
  }
  // 使うところを選ぶのを待つ間も、次の作品を作れるように、作り終えてから足す
  if (opened) await addAsset(asset)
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
  return { creating, startError, uploading, imports, startFromFiles, startFromImport, dismissImport, startWithAi, startWithScript, startFromAsset, startFromVideo, useAudio }
}
