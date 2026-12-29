import { computed, ref, shallowRef, toRaw, watch } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import { assetName } from '../modules/asset.ts'
import type { ClipRange } from '../modules/clipRange.ts'
import { sortFiles, unusableMessage } from '../modules/fileDrop.ts'
import { MAX_MOVIE_AUDIO_CLIPS, MAX_MOVIE_VIDEO_CLIPS, newKey, videoClipOf } from '../modules/movie.ts'
import type { MovieEdit } from '../modules/movieEdit.ts'
import { emptyEdit, projectInputOf, projectTitleOf } from '../modules/project.ts'
import { emptyDetails } from '../modules/scenarioExample.ts'
import { newProjectScript, type ProjectScript, savedAi } from '../modules/projectAi.ts'
import { videoName } from '../modules/video.ts'
import type { Asset, SavedScript, Video, YoutubeImportJob } from '../types/api.ts'
import { setJobPlace } from './useJobPlaces.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'
import { clipsOfAsset, measure, type RangePick, type RangeSource, type StartedClip, uploadAsset, useMovieEditor } from './useMovieEditor.ts'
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
const { openProject } = useProjectEditor()
const { showStarted, error: editorError } = useMovieEditor()
const { jobs, trackJob, removeJob } = useJobs()
const { tab, go } = useNavigation()
const { autoConfirm, lostReferences } = useProjectScript()
const { assetsOf } = useSavedScripts()

// 制作の始めの画面で、中身の代わりに開いているもの（YouTube の取り込み・AIの台本）
const panel = ref<'youtube' | 'ai' | null>(null)
// 「使うところを選ぶ」画面で選んでいる途中の、これから作品にする動画。作品はまだ無いので、編集の画面のもの（picking）とは分ける
const choosing = shallowRef<RangePick | null>(null)

// 使うところを選んでもらう。やめたら null
function chooseRange(source: RangeSource, maxRanges: number): Promise<ClipRange[] | null> {
  return new Promise((resolve) => {
    choosing.value = {
      ...source,
      id: newKey('pick'),
      initial: null,
      maxRanges,
      done: (ranges) => {
        choosing.value = null
        resolve(ranges)
      },
    }
  })
}
// 選んでいる途中でほかの画面へ移ったら、選ぶのをやめたことにする
watch(tab, () => choosing.value?.done(null))

type Built = { edit: MovieEdit; last: StartedClip }

// 素材を並べた、新しい作品の中身。名前は、最初に入った素材から付ける。1つも入らなければ null。
// 制作の始めの画面にいる間は、長い動画の使うところを選んでもらう。ほかの画面へ移っていたら、まるごと使う。
// 読めなかった・入りきらなかった素材の理由は、problems に足す
async function build(assets: Asset[], problems: string[] = [], pick = true): Promise<Built | null> {
  let built: Built | null = null
  for (const asset of assets) {
    const name = t(assetName(asset))
    const edit: MovieEdit = built?.edit ?? emptyEdit(projectTitleOf(name))
    const room = asset.kind === 'audio' ? MAX_MOVIE_AUDIO_CLIPS - edit.audioClips.length : MAX_MOVIE_VIDEO_CLIPS - edit.videoClips.length
    if (room < 1) {
      problems.push(t({ en: `${name}: There is no more room on the timeline.`, ja: `${name}: タイムラインに置ける数を超えたので、足していません。` }))
      continue
    }
    const made = await clipsOfAsset(asset, pick ? (source) => (tab.value === 'new' ? chooseRange(source, room) : Promise.resolve([{ start: 0, end: source.seconds }])) : null)
    if (made === 'unreadable') problems.push(t({ en: `Could not read the length of ${name}.`, ja: `${name}の長さを読み込めませんでした。` }))
    else if (made && 'audio' in made) {
      built = { edit: { ...edit, audioClips: [...edit.audioClips, made.audio] }, last: { track: 'audio', index: edit.audioClips.length, media: null } }
    } else if (made) {
      built = { edit: { ...edit, videoClips: [...edit.videoClips, ...made.clips] }, last: { track: 'video', index: edit.videoClips.length, media: made.media } }
    }
  }
  return built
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

// 素材から作品を作って開く。何も入らなければ（使うところを選ぶのをやめたなど）、作品は作らない。
// 作るのは、入れるものがすべて決まってからの1回だけ。待つ間にほかの画面へ移っていたら、画面は動かさずに一覧へ足す
async function openWith(assets: Asset[], problems: string[]) {
  const built = await build(assets, problems)
  const id = built && (await create(built.edit))
  if (!built || id === null || tab.value !== 'new') return
  if (!(await openProject(id, true))) return
  showStarted(built.last)
  // 足せなかったファイルの理由は、移った先の画面に出す
  if (problems.length > 0) editorError.value = problems.join('\n')
}

// ファイルを素材として保存し、作品を作って開く。どの画面から始めても、制作の始めの画面で待つ
async function startFromFiles(files: File[]) {
  if (creating.value || files.length === 0) return
  creating.value = true
  startError.value = null
  go('new')
  const assets: Asset[] = []
  const { usable, unusable } = sortFiles(files)
  const problems: string[] = unusable.length > 0 ? [t(unusableMessage(unusable))] : []
  try {
    for (const [index, file] of usable.entries()) {
      uploading.value = { current: index + 1, total: usable.length }
      const result = await uploadAsset(file)
      if ('asset' in result) assets.push(result.asset)
      else problems.push(result.problem)
    }
    uploading.value = null
    await openWith(assets, problems)
    // 作品を作れなかった理由が出ていれば、そちらを残す
    if (problems.length > 0) startError.value ??= problems.join('\n')
  } finally {
    uploading.value = null
    creating.value = false
  }
}

// ---- YouTube から

// 取り込み終わったら作品にするジョブ。画面を閉じると忘れるが、取り込んだ動画は素材に残る
const importIds = ref<string[]>([])
// 制作の始めの画面と作品の一覧に「取り込み中」のカードで出すジョブ。失敗したものは、理由を見て閉じるまで残す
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
    // 範囲を選んで取り込んだものなので、まるごと使う
    const problems: string[] = []
    const built = await build([asset], problems, false)
    if (problems.length > 0) startError.value = problems.join('\n')
    const projectId = built && (await create(built.edit))
    if (!built || projectId === null) continue
    setJobPlace(id, { projectId, ticket: null })
    // 制作の始めの画面で待っていたなら、そのまま開く。次のものを始めているなら、画面は動かさない
    if (tab.value === 'new' && !creating.value && panel.value === null && (await openProject(projectId, true))) showStarted(built.last)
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
  const from = tab.value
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
    if (tab.value === from) void openProject(id, true)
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
  const from = tab.value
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
    if (tab.value === from) void openProject(id, true)
  } finally {
    creating.value = false
  }
}

// ---- 作ったものから

// 素材から新しい作品を作って開く。長い動画は、制作の始めの画面で使うところを選んでもらう
async function startFromAsset(asset: Asset) {
  if (creating.value) return
  creating.value = true
  startError.value = null
  go('new')
  const problems: string[] = []
  try {
    await openWith([asset], problems)
    if (problems.length > 0) startError.value ??= problems.join('\n')
  } finally {
    creating.value = false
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
    const id = await create({ ...emptyEdit(projectTitleOf(title)), orientation: video.orientation, videoClips: [clip] })
    if (id !== null) void openProject(id, true)
  } finally {
    creating.value = false
  }
}

export function useProjectStart() {
  return { creating, startError, uploading, choosing, panel, imports, startFromFiles, startFromImport, dismissImport, startWithAi, startWithScript, startFromAsset, startFromVideo }
}
