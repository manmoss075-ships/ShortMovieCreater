import { computed, ref, shallowRef, toRaw } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { assetName } from '../modules/asset.ts'
import { type ClipRange, PICK_RANGE_SECONDS } from '../modules/clipRange.ts'
import { audioLast, sortFiles, unusableMessage } from '../modules/fileDrop.ts'
import type { Localized } from '../modules/i18n.ts'
import {
  type AudioClip,
  audioClipOf,
  audioEnd,
  clamp,
  clampZoomPercent,
  DEFAULT_IMAGE_SECONDS,
  FIXED_TEXT_ROLES,
  type FixedText,
  type FixedTextRole,
  fixedKey,
  fixedRoleOf,
  joinClipKey,
  joinKey,
  MAX_MOVIE_AUDIO_CLIPS,
  MAX_MOVIE_SUBTITLES,
  MAX_SUBTITLE_LENGTH,
  MAX_SUBTITLE_TRACKS,
  MAX_MOVIE_VIDEO_CLIPS,
  MIN_CLIP_SECONDS,
  moveToSlot,
  type MovieCandidate,
  movieCandidates,
  type MovieOrientation,
  missingProblem,
  movieProblem,
  movieRequestBody,
  nearestSlot,
  newKey,
  newSubtitleAt,
  newSubtitleTrack,
  nextZoomPercent,
  pxPerSecondAt,
  rangedClip,
  snap,
  snapDown,
  splitVideoClip,
  SUBTITLE_TRACK_KINDS,
  type SubtitleClip,
  type SubtitleTrack,
  type SubtitleTrackKind,
  subtitleEnd,
  trackIdOfKey,
  trackKey,
  videoAt,
  type VideoClip,
  videoClipOf,
  videoStarts,
  videoTotal,
  type VideoSource,
} from '../modules/movie.ts'
import { fillMovie, musicOf, replaceMusic } from '../modules/music.ts'
import { duplicateScene, followScenes, insertLines, joinSubtitles, neighborSubtitle, nextSlot, type SubtitleSlot } from '../modules/scenes.ts'
import { followTrackLook, lookForTrack } from '../modules/textLook.ts'
import { editSources, type MovieEdit, sameMovieEdit } from '../modules/movieEdit.ts'
import { emptyEdit } from '../modules/project.ts'
import { extendToVoice, placeSpeech, shiftVoices, type SpeechTarget } from '../modules/voice.ts'
import type { Asset, BeatSummary, MovieJob, MovieTransition, SpeechLine, TextStyle } from '../types/api.ts'
import { createEditHistory } from './useEditHistory.ts'
import { useLastLook } from './useLastLook.ts'
import { useLocale } from './useLocale.ts'
import { BeatLoadError, renderSavedBeat } from './useSavedBeat.ts'
import { forgetFailedFrames } from './useVideoFrames.ts'
import { useVideoLibrary } from './useVideoLibrary.ts'

// 足す位置。タイムラインにドラッグして落としたときの、落とした位置（タイムラインの頭からの秒）。
// 映像はその位置にいちばん近い境目に入れ、音声はその位置に置く。いくつも足すときは、足したものの後ろへ進める。
// 指定が無ければ、映像はトラックの最後、音声は再生位置
// split が true なら、映像は at の位置でクリップを分けてから、ちょうどそこに入れる（無ければいちばん近い境目に入れる）
// transition があれば、入れた映像の前後のつなぎ目（入り・出）にその切り替えを入れる
export type Place = { at: number; split?: boolean; transition?: MovieTransition }

// いま開いている作品の編集の状態。ほかの画面を見に行っても組んだタイムラインが残るよう、関数の外に1つだけ持つ。
// 作品を開くときは openMovieEdit() でまるごと入れ替える
const videoClips = ref<VideoClip[]>([])
const audioClips = ref<AudioClip[]>([])
const subtitles = ref<SubtitleClip[]>([])
const title = ref('')
const orientation = ref<MovieOrientation>('vertical')
// 映像のトラックの動画の、もとの音の音量の倍率（0〜2）
const originalVolume = ref(1)
// 字幕の段（上から順に）。変えるときは、中身を書き換えずに新しいものに置き換える
const subtitleTracks = ref<SubtitleTrack[]>([])
// 最後に使った段の id。段を決めずに字幕を入れるときは、この段から空きを探す
const recentTrack = ref<string | null>(null)
// 動画の間ずっと出す文字（タイトル・アーティスト名・下の文字）
const fixedTexts = ref<FixedText[]>([])
// 選んでいるもの（クリップ・つなぎ目・字幕の段・ずっと出す文字）の key。画面のどこで選んでも、この1つを変える
const selectedKey = ref<string | null>(null)
// 最後に足したクリップ（映像・音声・字幕）の key。Timeline がそのクリップを見える位置に出す
const addedKey = ref<string | null>(null)
// 再生位置（タイムラインの頭からの秒）
const playhead = ref(0)
// Timeline の倍率（%）。100% が既定
const zoomPercent = ref(100)
// 1秒を何 px で描くか
const pxPerSecond = computed(() => pxPerSecondAt(zoomPercent.value))
// 右クリックのメニューで選んだ、足すものを入れる位置。null なら、映像は最後・音声は再生位置に足す
const insertPlace = ref<Place | null>(null)
// 画像を足すときに出す長さ（秒）。足すものの一覧で決める
const imageSeconds = ref(DEFAULT_IMAGE_SECONDS)
// 「使うところを選ぶ」画面で選んでいる途中のもの。initial があれば、置いてあるクリップの範囲の選び直し。
// 選び終わると、選んだ範囲（やめたら null）を done に渡す
export type RangePick = {
  id: string
  url: string
  title: string
  seconds: number
  initial: ClipRange | null
  maxRanges: number
  done: (ranges: ClipRange[] | null) => void
}
// 作品を作るときに最後に入れたもの。index は、そのトラックの中の番号
export type StartedClip = { track: 'video' | 'audio'; index: number; media: MovieOrientation | null }
const picking = shallowRef<RangePick | null>(null)
// 続けて頼まれたら、前のものを選び終わってから開く
let lastPick: Promise<unknown> = Promise.resolve()
// 最後に足した、動画の向きと合わないクリップ
const misfit = ref<{ key: string; media: MovieOrientation } | null>(null)
// 依頼中か・素材を足している途中か
const loading = ref(false)
const busy = ref(false)
const error = ref('')
// 保存したビートの一覧と、素材の一覧を作り直すための数（アップロードするたびに増やす）
const beats = ref<BeatSummary[]>([])
const uploadCount = ref(0)

// 作品を開くたびに増える番号。時間のかかる処理は、始めたときの番号と比べて、変わっていたら結果を捨てる
// （前の作品のために待っていたものを、次の作品に入れないため）
const session = ref(0)

// ---- 編集の状態（元に戻す・やり直すと、自動保存の対象）

// 今の編集の状態をまとめる
function readEdit(): MovieEdit {
  return {
    title: title.value,
    orientation: orientation.value,
    originalVolume: originalVolume.value,
    videoClips: toRaw(videoClips.value),
    audioClips: toRaw(audioClips.value),
    subtitles: toRaw(subtitles.value),
    subtitleTracks: toRaw(subtitleTracks.value),
    fixedTexts: toRaw(fixedTexts.value),
  }
}

// 編集の状態を画面に戻す
function writeEdit(edit: MovieEdit) {
  title.value = edit.title
  orientation.value = edit.orientation
  originalVolume.value = edit.originalVolume
  videoClips.value = edit.videoClips
  audioClips.value = edit.audioClips
  subtitles.value = edit.subtitles
  subtitleTracks.value = edit.subtitleTracks
  fixedTexts.value = edit.fixedTexts
}

// ファイルが無くなっている素材・動画の URL。元に戻せば使えるよう、使っているクリップは外さずに残し、書き出しだけを止める。
// 編集の状態には入れない（無くなった・戻ったことで、作品が変わったことにしないため）
const missingUrls = ref<ReadonlySet<string>>(new Set())
// 確かめた回数。続けて確かめたとき、古い結果で上書きしないために使う
let checks = 0

const history = createEditHistory(readEdit, writeEdit, sameMovieEdit)

// ---- 場面（映像のクリップ）と字幕を、いっしょに動かす

// 続けて変えている場面（端のドラッグなど）の、変え始めたときと、今の並び。
// 縮めて消えた字幕が、同じドラッグで伸ばし直せば戻るよう、いつも変え始めたときの並びから字幕を計算する
type Scenes = { clips: VideoClip[]; subtitles: SubtitleClip[] }
let gesture: { from: Scenes; to: Scenes } | null = null

function scenesNow(): Scenes {
  return { clips: toRaw(videoClips.value), subtitles: toRaw(subtitles.value) }
}

const NO_ROOM_AFTER: Localized = {
  en: 'There is no room for more subtitles. Add a scene, or make a scene longer.',
  ja: 'これより後ろに、字幕の入るところがありません。場面を足すか、長くしてください。',
}

// 字幕の入るところが無い知らせを、場面を変えたりほかのものを選んだりしたら消す
function clearNoRoom() {
  if (error.value === t(NO_ROOM_AFTER)) error.value = ''
}

// 映像のクリップの並びを next にし、字幕もそれに合わせて動かす（どちらも、元に戻すときは1回）
function changeScenes(next: VideoClip[]) {
  clearNoRoom()
  const now = scenesNow()
  const from = gesture && gesture.to.clips === now.clips && gesture.to.subtitles === now.subtitles ? gesture.from : now
  videoClips.value = next
  subtitles.value = followScenes(from.clips, next, from.subtitles)
  gesture = { from, to: scenesNow() }
}

// 元に戻す履歴の区切り。次に場面を変えたら、そのときの並びから数え直す
function cut() {
  gesture = null
  history.cut()
}

// 今の編集の状態（保存する中身）
export function currentMovieEdit(): MovieEdit {
  return readEdit()
}

// 編集の状態を edit に入れ替える。元に戻す履歴・選択・再生位置も新しくし、前の作品の続きは何も残さない。
// 作品を閉じるときは、空の状態（emptyEdit）を渡す
export function openMovieEdit(edit: MovieEdit) {
  session.value++
  // 前の作品のために「使うところを選ぶ」画面を開いていたら、何も選ばずに閉じる
  picking.value?.done(null)
  lastPick = Promise.resolve()
  writeEdit(edit)
  selectedKey.value = null
  addedKey.value = null
  playhead.value = 0
  zoomPercent.value = 100
  insertPlace.value = null
  misfit.value = null
  loading.value = false
  busy.value = false
  error.value = ''
  missingUrls.value = new Set()
  recentTrack.value = null
  gesture = null
  history.reset()
}
writeEdit(emptyEdit())
history.reset()

// 幅と高さから、横か縦か。正方形と、大きさが分からないときは null
function orientationOf(width: number, height: number): MovieOrientation | null {
  if (width === height) return null
  return width > height ? 'horizontal' : 'vertical'
}

// 動画・音声のファイルの長さ（秒）と、動画なら向き（回転の情報を当てたあと）を、読み込んで確かめる。読めなければ null
export function measure(url: string, kind: 'video' | 'audio'): Promise<{ seconds: number; media: MovieOrientation | null } | null> {
  return new Promise((resolve) => {
    const element = document.createElement(kind)
    element.preload = 'metadata'
    element.onloadedmetadata = () => {
      const media = element instanceof HTMLVideoElement ? orientationOf(element.videoWidth, element.videoHeight) : null
      resolve(Number.isFinite(element.duration) ? { seconds: element.duration, media } : null)
    }
    element.onerror = () => resolve(null)
    element.src = url
  })
}

// 画像の向き。読めなければ null
export function measureImage(url: string): Promise<MovieOrientation | null> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve(orientationOf(image.naturalWidth, image.naturalHeight))
    image.onerror = () => resolve(null)
    image.src = url
  })
}

const { t } = useLocale()

// ファイルを素材として保存する。できなければ、その理由を返す
export async function uploadAsset(file: File): Promise<{ asset: Asset } | { problem: string }> {
  const form = new FormData()
  form.append('file', file)
  try {
    const res = await fetch('/api/assets', { method: 'POST', body: form })
    const body: unknown = await res.json().catch(() => null)
    if (res.ok) return { asset: body as Asset }
    return { problem: `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the file', ja: 'ファイル' }))}` }
  } catch {
    return { problem: t(CANNOT_CONNECT) }
  }
}

// 「使うところを選ぶ」画面を開き、選んだ範囲を返す。やめたら（待っている間に別の作品を開いたときも）null。
// maxRanges は、前のものを選び終わって開くときに数える（前のものでクリップが増えるため）。1つも選べなければ開かずに null
function pickRanges(pick: Omit<RangePick, 'id' | 'done' | 'maxRanges'>, maxRanges: () => number): Promise<ClipRange[] | null> {
  const opened = session.value
  const chosen = lastPick.then(
    () =>
      new Promise<ClipRange[] | null>((resolve) => {
        const max = opened === session.value ? maxRanges() : 0
        if (max < 1) {
          resolve(null)
          return
        }
        picking.value = {
          ...pick,
          maxRanges: max,
          id: newKey('pick'),
          done: (ranges) => {
            picking.value = null
            resolve(ranges)
          },
        }
      }),
  )
  lastPick = chosen
  return chosen
}

// 「使うところを選ぶ」画面で選ぶ動画
export type RangeSource = { url: string; title: string; seconds: number }
// 素材1つから作ったクリップ。動画は、選んだ範囲の数だけある
export type AssetClips = { clips: VideoClip[]; media: MovieOrientation | null } | { audio: AudioClip }

// 素材をクリップにする。choose があれば、長い動画は使うところを選んでもらう（無ければまるごと使う）。
// 選ぶのをやめたら null
export async function clipsOfAsset(
  asset: Asset,
  choose: ((source: RangeSource) => Promise<ClipRange[] | null>) | null,
): Promise<AssetClips | 'unreadable' | null> {
  const title = t(assetName(asset))
  const base = { type: 'asset' as const, assetId: asset.id, url: asset.url, title }
  if (asset.kind === 'image') {
    const media = await measureImage(asset.url)
    return { clips: [videoClipOf({ ...base, kind: 'image', sourceSeconds: null }, imageSeconds.value)], media }
  }
  const measured = await measure(asset.url, asset.kind)
  if (measured === null) return 'unreadable'
  const { seconds, media } = measured
  if (asset.kind === 'audio') return { audio: audioClipOf({ assetId: asset.id, url: asset.url, title, sourceSeconds: seconds }, 0) }
  const clip = videoClipOf({ ...base, kind: 'video', sourceSeconds: seconds })
  if (!choose || seconds <= PICK_RANGE_SECONDS) return { clips: [clip], media }
  const ranges = await choose({ url: asset.url, title, seconds })
  return ranges && ranges.length > 0 ? { clips: ranges.map((range) => ({ ...rangedClip(clip, range), key: newKey('video') })), media } : null
}

// ファイルがあるか。バックエンドに届かないなど、分からなければ null
async function fileExists(url: string): Promise<boolean | null> {
  try {
    // 中身は要らないので、先頭だけを頼む
    const res = await fetch(url, { headers: { Range: 'bytes=0-0' } })
    void res.body?.cancel().catch(() => {})
    if (res.ok) return true
    return res.status === 404 ? false : null
  } catch {
    return null
  }
}

const { recall, remember } = useLastLook()

// タイムラインで動画を組み、1本の動画にするのを依頼する画面
export function useMovieEditor() {
  const { videos } = useVideoLibrary()

  const total = computed(() => videoTotal(videoClips.value))
  const candidates = computed(() => movieCandidates(videos.value))
  // タイムラインで使っている素材・動画の URL
  const sourceUrls = computed(() => [...editSources(readEdit()).keys()])
  // ファイルが無くなっているクリップの、素材・動画の名前
  const missingNames = computed(() => [...editSources(readEdit())].filter(([url]) => missingUrls.value.has(url)).map(([, name]) => name))
  const problem = computed(() => movieProblem(videoClips.value, audioClips.value, subtitles.value) ?? missingProblem(missingNames.value))
  const selectedVideo = computed(() => videoClips.value.find((clip) => clip.key === selectedKey.value) ?? null)
  const selectedAudio = computed(() => audioClips.value.find((clip) => clip.key === selectedKey.value) ?? null)
  const selectedSubtitle = computed(() => subtitles.value.find((clip) => clip.key === selectedKey.value) ?? null)
  const selectedFixed = computed(() => fixedTexts.value.find((fixed) => fixedKey(fixed.role) === selectedKey.value) ?? null)
  // 見出しを押して選んでいる段
  const selectedTrack = computed(() => subtitleTracks.value.find((track) => track.id === trackIdOfKey(selectedKey.value)) ?? null)
  // 選んでいるつなぎ目の後ろのクリップ（1本目の前はつなぎ目ではないので選べない）
  const selectedJoin = computed(() => {
    const key = joinClipKey(selectedKey.value)
    const index = videoClips.value.findIndex((clip) => clip.key === key)
    return index > 0 ? (videoClips.value[index] ?? null) : null
  })

  // 向きの合わないクリップの知らせ。向きを変えたか、外したか、画面いっぱいに広げたら消える
  const misfitMedia = computed(() => {
    const clip = videoClips.value.find((item) => item.key === misfit.value?.key)
    return clip && !clip.framing && misfit.value && misfit.value.media !== orientation.value ? misfit.value.media : null
  })

  function dismissMisfit() {
    misfit.value = null
  }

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

  // できあがった動画を、映像のトラックに足す（place が無ければ最後）
  async function addCandidate(candidate: MovieCandidate, place?: Place) {
    error.value = ''
    if (videoFull()) return
    const opened = session.value
    const measured = await measure(candidate.video.url, 'video')
    if (opened !== session.value) return
    const seconds = measured?.seconds ?? candidate.video.duration_seconds
    pushVideos(
      [videoClipOf({ type: 'video', videoId: candidate.video.id, url: candidate.video.url, title: candidate.title, sourceSeconds: seconds })],
      measured?.media ?? candidate.video.orientation,
      place,
    )
  }

  // 動画のIDから、できあがった動画を足す（一覧からドラッグして落としたとき）
  async function addCandidateById(videoId: string, place?: Place) {
    const candidate = candidates.value.find((item) => item.video.id === videoId)
    if (candidate) await addCandidate(candidate, place)
  }

  // 素材を足す。画像・動画は映像のトラックに（place が無ければ最後）、音声は音声のトラックに（place が無ければ再生位置）置く。
  // 長い動画は、使うところを選んでもらってから、選んだ数だけのクリップにして足す（やめたら足さない）。
  // whole なら、長くても選んでもらわずにまるごと足す（YouTube から、範囲を選んで取り込んだとき）
  async function addAsset(asset: Asset, place?: Place, whole = false) {
    error.value = ''
    const opened = session.value
    if (asset.kind !== 'audio' && videoFull()) return
    const room = () => (videoFull() ? 0 : MAX_MOVIE_VIDEO_CLIPS - videoClips.value.length)
    const made = await clipsOfAsset(asset, whole ? null : (source) => pickRanges({ ...source, initial: null }, room))
    if (opened !== session.value || made === null) return
    if (made === 'unreadable') unreadable(t(assetName(asset)))
    else if ('audio' in made) placeAudio({ ...made.audio, at: snap(Math.max(0, place?.at ?? playhead.value)) }, place)
    else if (!videoFull()) pushVideos(made.clips, made.media, place)
  }

  // 作品を作って開いた直後に、最後に入れたもの（映像なら、その最初のクリップ）を選び、向きが合わなければ知らせる
  function showStarted({ track, index, media }: StartedClip) {
    const clip = (track === 'video' ? videoClips : audioClips).value[index]
    if (!clip) return
    select(clip.key)
    addedKey.value = clip.key
    misfit.value = media && media !== orientation.value ? { key: clip.key, media } : null
  }

  // 音声のトラックに clip を置いて選ぶ
  function placeAudio(clip: AudioClip, place?: Place) {
    if (audioFull()) return
    cut()
    audioClips.value = [...audioClips.value, clip]
    select(clip.key)
    addedKey.value = clip.key
    // 続けて足すものは、この音声の後ろに置く
    if (place) place.at = audioEnd(clip)
  }

  // ---- 音楽

  // 音声の素材を、1つのクリップにする。長さを読めなければ、error に理由を出して null。
  // 待っている間に別の作品を開いていたら null
  async function audioOf(asset: Asset, beatId: string | null): Promise<AudioClip | null> {
    const opened = session.value
    const name = t(assetName(asset))
    const measured = await measure(asset.url, 'audio')
    if (opened !== session.value) return null
    if (!measured) {
      unreadable(name)
      return null
    }
    return { ...audioClipOf({ assetId: asset.id, url: asset.url, title: name, sourceSeconds: measured.seconds }, 0), beatId }
  }

  // 音楽として足す（頭から鳴らし、動画より短ければ繰り返し、終わりを小さくする）。
  // replaceKey があれば、その音楽と入れ替える（置いた位置・大きさ・終わり方は残す）。できたら true
  async function addMusic(asset: Asset, replaceKey: string | null = null, beatId: string | null = null): Promise<boolean> {
    error.value = ''
    if (replaceKey === null && audioFull()) return false
    const next = await audioOf(asset, beatId)
    if (!next) return false
    if (replaceKey === null) {
      placeAudio(musicOf(next, total.value))
      return true
    }
    const current = audioClips.value.find((clip) => clip.key === replaceKey)
    if (!current) return false
    cut()
    updateAudio(replaceKey, replaceMusic(current, next, total.value))
    select(replaceKey)
    return true
  }

  // 置いてある動画のクリップの、使うところを選び直す
  async function repickRange(clip: VideoClip) {
    const { url, title: name, sourceSeconds } = clip.source
    if (sourceSeconds === null) return
    const initial = { start: clip.start, end: clip.start + clip.seconds }
    const [range] = (await pickRanges({ url, title: name, seconds: sourceSeconds, initial }, () => 1)) ?? []
    // 選んでいる間に変わっていてもよいよう、今のクリップを直す
    const current = videoClips.value.find((item) => item.key === clip.key)
    if (!range || !current) return
    cut()
    updateVideo(clip.key, rangedClip(current, range))
  }

  // change で場面を足す。繰り返して動画の終わりまで鳴らしている音楽は、足したあとも終わりまで鳴らす
  function keepFilling(change: () => void) {
    const before = total.value
    const filling = audioClips.value.filter((clip) => clip.repeat > 1 && audioEnd(clip) >= before - 1e-6).map((clip) => clip.key)
    change()
    if (filling.length > 0) audioClips.value = audioClips.value.map((clip) => (filling.includes(clip.key) ? fillMovie(clip, total.value) : clip))
  }

  // 映像のクリップを、続けて足す（元に戻すときは1回で全部戻る）。
  // place があれば、その位置にいちばん近い境目に入れる（無ければ最後）。media は、もとの映像の向き
  function pushVideos(clips: VideoClip[], media: MovieOrientation | null, place?: Place) {
    const first = clips[0]
    const last = clips.at(-1)
    if (!first || !last) return
    // 長さを読み終えてから足すので、そのあいだにした別の操作とまとめない
    cut()
    if (place?.split) splitAt(place.at)
    const slot = place ? nearestSlot(videoClips.value, place.at) : videoClips.value.length
    const next = [...videoClips.value]
    const transition = place?.transition
    if (transition) {
      // 入り（前の映像からこの映像へ）と、出（この映像から後ろの映像へ）。1本目の前はつなぎ目ではないので使われない
      next.splice(slot, 0, { ...first, transition }, ...clips.slice(1))
      const after = next[slot + clips.length]
      if (after) next[slot + clips.length] = { ...after, transition }
    } else next.splice(slot, 0, ...clips)
    keepFilling(() => changeScenes(next))
    select(first.key)
    addedKey.value = first.key
    misfit.value = media && media !== orientation.value ? { key: first.key, media } : null
    // 続けて足すものは、このクリップの後ろに入れる
    if (place) place.at = (videoStarts(next)[slot + clips.length - 1] ?? 0) + last.seconds
  }

  // 段 track に新しく入れる字幕の見た目。その段で最後に使ったもの。段の見た目のままでよければ null。
  // 作品にまだ字幕が無ければ、ほかの作品で最後に使ったもの
  function newSubtitleLook(track: string): TextStyle | null {
    const last = subtitles.value.filter((clip) => clip.track === track).at(-1)
    if (last) return last.style
    return subtitles.value.length === 0 && subtitleTracks.value.length === 1 ? recall('subtitle', orientation.value) : null
  }

  function subtitleFull(): boolean {
    if (subtitles.value.length < MAX_MOVIE_SUBTITLES) return false
    error.value = t({ en: `Up to ${MAX_MOVIE_SUBTITLES} subtitles.`, ja: `字幕は${MAX_MOVIE_SUBTITLES}個までです。` })
    return true
  }

  // 「字幕を書く…」で書き足す段。最後に使った段（無ければ、いちばん上の段）
  const writingTrack = computed(() => (subtitleTracks.value.find((track) => track.id === recentTrack.value) ?? subtitleTracks.value[0])?.id ?? '')

  // 段 track の、決めた時間に字幕を入れて選ぶ。入れられなければ null
  function insertSubtitle(slot: SubtitleSlot, track = writingTrack.value): SubtitleClip | null {
    error.value = ''
    if (subtitleFull()) return null
    cut()
    const clip: SubtitleClip = { key: newKey('subtitle'), track, text: '', ...slot, position: null, style: newSubtitleLook(track) }
    subtitles.value = [...subtitles.value, clip]
    select(clip.key)
    addedKey.value = clip.key
    return clip
  }

  // clip を書き終えて、次の字幕へ進む。すぐ後ろが空いていれば新しい字幕を入れ、空いていなければ次の字幕を選ぶ。
  // 進めなければ null
  function nextSubtitle(clip: SubtitleClip): SubtitleClip | null {
    const following = neighborSubtitle(subtitles.value, clip, 1)
    const slot = nextSlot(videoClips.value, subtitles.value, clip.track, subtitleEnd(clip))
    if (slot && (!following || slot.at < following.at)) return insertSubtitle(slot, clip.track)
    if (following) select(following.key)
    else error.value = t(NO_ROOM_AFTER)
    return following
  }

  // 何行かの文章を、clip の中に貼り付ける。1行目は clip に入れ、残りは後ろの空いているところに1行ずつ入れる。
  // head・tail は、貼り付けたところの前と後ろの文字。最後に入れた字幕を返す
  function pasteLines(clip: SubtitleClip, head: string, lines: string[], tail: string): SubtitleClip {
    const [first = '', ...rest] = lines
    error.value = ''
    cut()
    const limited = (text: string) => text.slice(0, MAX_SUBTITLE_LENGTH)
    const base = subtitles.value.map((item) => (item.key === clip.key ? { ...item, text: limited(head + first) } : item))
    const result = insertLines(
      videoClips.value,
      base,
      clip.track,
      subtitleEnd(clip),
      rest,
      (text, slot) => ({ key: newKey('subtitle'), track: clip.track, text, ...slot, position: clip.position, style: clip.style }),
      MAX_MOVIE_SUBTITLES,
    )
    const last = result.added.at(-1) ?? { ...clip, text: limited(head + first) }
    subtitles.value = result.subtitles.map((item) => (item.key === last.key ? { ...item, text: limited(item.text + tail) } : item))
    select(last.key)
    if (result.left > 0) {
      error.value = t({
        en: `${result.left} ${result.left === 1 ? 'line' : 'lines'} did not fit. Add a scene, or make a scene longer.`,
        ja: `${result.left}行は入りきりませんでした。場面を足すか、長くしてください。`,
      })
    }
    return last
  }

  // clip を、同じ段の前の字幕につなぐ。つないだ字幕と、つなぎ目の文字の位置を返す。つなげなければ null
  function joinToPrevious(clip: SubtitleClip): { key: string; caret: number } | null {
    const previous = neighborSubtitle(subtitles.value, clip, -1)
    const joined = previous && joinSubtitles(videoClips.value, previous, clip)
    if (!previous || !joined) return null
    cut()
    subtitles.value = subtitles.value.filter((item) => item.key !== clip.key).map((item) => (item.key === previous.key ? joined : item))
    if (clip.text === '') history.forgetRoundTrip()
    select(previous.key)
    return { key: previous.key, caret: previous.text.length }
  }

  // at 秒目（無ければ再生位置）に空の字幕を入れて選ぶ。入れられなければ、error に理由を出して null。
  // track を決めなければ、最後に使った段から順に空きを探し、どの段も埋まっていれば段を足して入れる
  function addSubtitle(at = playhead.value, track?: string): SubtitleClip | null {
    error.value = ''
    if (subtitleFull()) return null
    const ids = subtitleTracks.value.map(({ id }) => id)
    const recent = ids.filter((id) => id === recentTrack.value)
    const order = track !== undefined ? [track] : [...recent, ...ids.filter((id) => id !== recentTrack.value)]
    let clip: SubtitleClip | null = null
    for (const id of order) clip ??= newSubtitleAt(subtitles.value, id, at)
    if (!clip && track !== undefined) {
      error.value = t({ en: 'There is no room for a subtitle here. Use another track.', ja: 'ここには字幕を入れる空きがありません。別の段に入れてください。' })
      return null
    }
    cut()
    if (!clip) {
      const added = addSubtitleTrack('text')
      clip = added && newSubtitleAt(subtitles.value, added.id, at)
    }
    if (!clip) return null
    clip = { ...clip, style: newSubtitleLook(clip.track) }
    subtitles.value = [...subtitles.value, clip]
    select(clip.key)
    addedKey.value = clip.key
    return clip
  }

  // ---- 字幕の段

  // いちばん下に段を足して選ぶ。これ以上足せなければ、error に理由を出して null
  function addSubtitleTrack(kind: SubtitleTrackKind): SubtitleTrack | null {
    error.value = ''
    if (subtitleTracks.value.length >= MAX_SUBTITLE_TRACKS) {
      error.value = t({ en: `Up to ${MAX_SUBTITLE_TRACKS} subtitle tracks.`, ja: `字幕の段は${MAX_SUBTITLE_TRACKS}つまでです。` })
      return null
    }
    const label = t(SUBTITLE_TRACK_KINDS[kind].label)
    const name = kind === 'text' ? `${label} ${subtitleTracks.value.length + 1}` : label
    const track = newSubtitleTrack(subtitleTracks.value, kind, name)
    subtitleTracks.value = [...subtitleTracks.value, track]
    select(trackKey(track.id))
    return track
  }

  // 段の設定を変える。見た目を変えたら、自分の見た目を持つ字幕にも、変えたところだけを当てる
  function updateSubtitleTrack(next: SubtitleTrack) {
    const before = subtitleTracks.value.find((track) => track.id === next.id)
    if (before) subtitles.value = followTrackLook(toRaw(subtitles.value), before, next, orientation.value)
    subtitleTracks.value = subtitleTracks.value.map((track) => (track.id === next.id ? next : track))
  }

  // 段を、置いてある字幕ごと消す（最後の1段は消さない）。返す関数は、「元に戻す」1回で消す前に戻せる間だけ true を返す
  function removeSubtitleTrack(id: string): (() => boolean) | null {
    if (subtitleTracks.value.length < 2) return null
    cut()
    subtitleTracks.value = subtitleTracks.value.filter((track) => track.id !== id)
    subtitles.value = subtitles.value.filter((clip) => clip.track !== id)
    select(null)
    return history.markLatest()
  }

  // 字幕の置く場所を、その段の場所にする。段のほかの字幕も、同じ場所にそろえる
  function usePlaceForTrack(clip: SubtitleClip) {
    const track = subtitleTracks.value.find(({ id }) => id === clip.track)
    if (!track || !clip.position) return
    updateSubtitleTrack({ ...track, position: clip.position })
    subtitles.value = subtitles.value.map((other) => (other.track === track.id ? { ...other, position: null } : other))
  }

  // 字幕の見た目を、その段のすべての字幕に使う
  function applyLookToTrack(clip: SubtitleClip, style: TextStyle) {
    const track = subtitleTracks.value.find(({ id }) => id === clip.track)
    if (!track) return
    cut()
    const next = lookForTrack(toRaw(subtitles.value), track, style)
    subtitles.value = next.subtitles
    subtitleTracks.value = subtitleTracks.value.map((item) => (item.id === track.id ? next.track : item))
    remember('subtitle', style, orientation.value)
  }

  // ---- ずっと出す文字

  // 役割 role の文字を足して選ぶ。もうあれば、それを選ぶ
  function addFixedText(role: FixedTextRole) {
    if (!fixedTexts.value.some((fixed) => fixed.role === role)) {
      cut()
      const added: FixedText = { role, text: '', position: null, style: recall(role, orientation.value) }
      // 並びは、いつもタイトル・アーティスト名・下の文字の順
      fixedTexts.value = FIXED_TEXT_ROLES.flatMap((item) => (item === role ? [added] : fixedTexts.value.filter((fixed) => fixed.role === item)))
    }
    select(fixedKey(role))
  }

  function updateFixedText(next: FixedText) {
    fixedTexts.value = fixedTexts.value.map((fixed) => (fixed.role === next.role ? next : fixed))
  }

  // ファイルを素材として保存する。できなければ error に理由を出して null。
  // 待っている間に別の作品を開いていたら（opened が今の番号と違えば）、素材には残すが、足さないよう null
  async function saveFile(file: File, opened: number): Promise<Asset | null> {
    const result = await uploadAsset(file)
    if (opened !== session.value) return null
    if ('asset' in result) return result.asset
    error.value = result.problem
    return null
  }

  // ---- AIが作ったものを入れる。待っている間に、ほかのものを直している・文字を打っていることがあるので、
  // 選んでいるものと再生位置は変えない。どれも、元に戻すのは1回

  type MadeVideo = Extract<VideoSource, { type: 'video' }>

  // key の場面の映像を、AIが作った動画に入れ替える。字幕・つなぎ・音の大きさは残す。長さは今のまま（足りなければ動画の長さ）。
  // 場面が消されていたら null。返す関数は、「元に戻す」1回で入れ替える前に戻せる間だけ true を返す
  function receiveScene(key: string, source: MadeVideo): (() => boolean) | null {
    const clip = videoClips.value.find((item) => item.key === key)
    if (!clip) return null
    cut()
    updateVideo(key, { ...clip, source, start: 0, seconds: Math.min(clip.seconds, snapDown(source.sourceSeconds)), framing: null })
    return history.markLatest()
  }

  // AIが作った動画を、場面（parts）に分けて最後に足し、字幕も入れる。場面の数の上限を超えるなら null
  function receiveMovie(source: MadeVideo, parts: { start: number; seconds: number; subtitle: string }[], media: MovieOrientation): (() => boolean) | null {
    if (videoClips.value.length + parts.length > MAX_MOVIE_VIDEO_CLIPS) return null
    cut()
    const base = videoClipOf(source)
    const clips = parts.map(({ start, seconds }) => ({ ...base, key: newKey('video'), start, seconds }))
    const track = writingTrack.value
    const style = newSubtitleLook(track)
    let at = total.value
    const added = parts.flatMap(({ seconds, subtitle }): SubtitleClip[] => {
      const start = at
      at += seconds
      return subtitle ? [{ key: newKey('subtitle'), track, text: subtitle, at: snap(start), seconds, position: null, style }] : []
    })
    keepFilling(() => changeScenes([...videoClips.value, ...clips]))
    subtitles.value = [...subtitles.value, ...added.slice(0, Math.max(0, MAX_MOVIE_SUBTITLES - subtitles.value.length))]
    const first = clips[0]
    if (first && media !== orientation.value) misfit.value = { key: first.key, media }
    return history.markLatest()
  }

  // 字幕を読み上げた音声（ticket は依頼の番号）を、字幕の時間に合わせて置く。同じ字幕の前の声は抜く。
  // 字幕がすべて消されていたら 'gone'、音声がいっぱいなら 'full'
  function receiveVoice(
    asset: Asset,
    sourceSeconds: number,
    ticket: string,
    targets: SpeechTarget[],
    lines: SpeechLine[],
  ): { isLatest: () => boolean; keys: Set<string>; moved: boolean } | 'gone' | 'full' {
    const clip = { ...audioClipOf({ assetId: asset.id, url: asset.url, title: t(assetName(asset)), sourceSeconds }, 0), speech: ticket }
    const placed = placeSpeech(toRaw(audioClips.value), toRaw(subtitles.value), clip, targets, lines)
    if (!placed) return 'gone'
    if (placed.audioClips.length > MAX_MOVIE_AUDIO_CLIPS) return 'full'
    cut()
    audioClips.value = placed.audioClips
    subtitles.value = placed.subtitles
    return { isLatest: history.markLatest(), keys: placed.keys, moved: placed.moved }
  }

  // keys の字幕を、声の終わりまで出す
  function extendSubtitles(keys: ReadonlySet<string>) {
    cut()
    subtitles.value = extendToVoice(toRaw(videoClips.value), toRaw(subtitles.value), toRaw(audioClips.value), keys)
    cut()
  }

  // 画像・動画・音声をアップロードして（素材としても残る）、タイムラインに足す。足せないものがあっても、残りは足す
  async function uploadFiles(files: File[], place?: Place) {
    await addFiles(files, (asset) => addAsset(asset, place))
  }

  // 画面に落とされたファイルを足す（タイムラインに落としたものは、位置が決まるので uploadFiles）。
  // 画像・動画は最後の場面にし、音声は音楽にする。音楽がもうあれば、2つ目からの音楽と同じく再生位置に置く
  async function dropFiles(files: File[]) {
    await addFiles(audioLast(files), async (asset) => {
      if (asset.kind === 'audio' && !audioClips.value.some((clip) => !clip.speech)) await addMusic(asset)
      else await addAsset(asset)
    })
  }

  // ファイルを1つずつ素材として保存し、add で足す。足せなかった理由は、まとめて最後に出す
  async function addFiles(files: File[], add: (asset: Asset) => Promise<unknown>) {
    const { usable, unusable } = sortFiles(files)
    const problems = new Set(unusable.length > 0 ? [t(unusableMessage(unusable))] : [])
    error.value = ''
    busy.value = true
    const opened = session.value
    try {
      for (const file of usable) {
        const asset = await saveFile(file, opened)
        if (asset) await add(asset)
        // 待っている間に別の作品を開いていたら、そちらには足さない
        if (opened !== session.value) return
        if (error.value) problems.add(error.value)
        error.value = ''
      }
    } finally {
      if (opened === session.value) {
        busy.value = false
        error.value = [...problems].join('\n')
      }
      uploadCount.value++
    }
  }

  // 音声のファイルをアップロードして、音楽として足す（replaceKey があれば、その音楽と入れ替える）。できたら true
  async function uploadAudio(file: File, replaceKey: string | null): Promise<boolean> {
    error.value = ''
    busy.value = true
    const opened = session.value
    try {
      const asset = await saveFile(file, opened)
      if (!asset) return false
      if (asset.kind === 'audio') return await addMusic(asset, replaceKey)
      error.value = t({ en: `${file.name}: Choose an audio file.`, ja: `${file.name}: 音声のファイルを選んでください。` })
      return false
    } finally {
      if (opened === session.value) busy.value = false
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

  // 保存したビートのアレンジ全体を1回分だけ WAV に書き出し、音声の素材として保存して、再生位置に置く。
  // music なら音楽として足し（replaceKey があれば、その音楽と入れ替える）、place は使わない。できたら true
  async function addBeat(beatId: string, place?: Place, music?: { replaceKey: string | null }): Promise<boolean> {
    error.value = ''
    if (!music?.replaceKey && audioFull()) return false
    busy.value = true
    const opened = session.value
    try {
      const file = await renderSavedBeat(beatId, () => ({ mode: 'repeat', times: 1 }))
      if (opened !== session.value) return false
      const asset = await saveFile(file, opened)
      if (!asset) return false
      uploadCount.value++
      if (music) return await addMusic(asset, music.replaceKey, beatId)
      const clip = await audioOf(asset, beatId)
      if (!clip) return false
      placeAudio({ ...clip, at: place?.at ?? playhead.value }, place)
      return true
    } catch (caught) {
      if (opened !== session.value) return false
      error.value =
        caught instanceof BeatLoadError
          ? t(caught.reason)
          : t({
              en: 'Could not turn the beat into audio. Check that Docker is running and try again.',
              ja: 'ビートを音声にできませんでした。Docker が動いているか確かめて、もう一度試してください。',
            })
      return false
    } finally {
      if (opened === session.value) busy.value = false
    }
  }

  // ---- 直す

  // 選ぶ。空のまま離れた字幕と、ずっと出す文字は消す
  function select(key: string | null) {
    const before = selectedKey.value
    if (before !== key) {
      dropEmptyText(before)
      clearNoRoom()
    }
    selectedKey.value = key
    recentTrack.value = trackIdOfKey(key) ?? subtitles.value.find((clip) => clip.key === key)?.track ?? recentTrack.value
  }

  // key が文字の無い字幕か、ずっと出す文字なら消す。足してすぐ離れただけなら、元に戻す履歴にも残さない
  function dropEmptyText(key: string | null) {
    const role = fixedRoleOf(key)
    const empty = (text: { text: string } | undefined) => text !== undefined && text.text.trim() === ''
    if (role ? !empty(fixedTexts.value.find((fixed) => fixed.role === role)) : !empty(subtitles.value.find((clip) => clip.key === key))) return
    if (role) fixedTexts.value = fixedTexts.value.filter((fixed) => fixed.role !== role)
    else subtitles.value = subtitles.value.filter((clip) => clip.key !== key)
    history.forgetRoundTrip()
  }

  // 見た目を変える。次に足す文字の見た目にもする
  function rememberLook(kind: 'subtitle' | FixedTextRole, style: TextStyle | null) {
    remember(kind, style, orientation.value)
  }

  // key のクリップを、直した next に入れ替える。長さや使うところが変われば、字幕もいっしょに動く
  function updateVideo(key: string, next: VideoClip) {
    changeScenes(videoClips.value.map((clip) => (clip.key === key ? next : clip)))
  }

  function updateAudio(key: string, next: AudioClip) {
    audioClips.value = audioClips.value.map((clip) => (clip.key === key ? next : clip))
  }

  function updateSubtitle(key: string, next: SubtitleClip) {
    subtitles.value = subtitles.value.map((clip) => (clip.key === key ? next : clip))
    recentTrack.value = next.track
  }

  // 映像のトラックの from 番目を、境目 slot へ動かす
  function moveVideo(from: number, slot: number) {
    changeScenes(moveToSlot(videoClips.value, from, slot))
  }

  // key の場面を、1つ前（direction が -1）か後ろ（1）へ動かす
  function shiftScene(key: string, direction: 1 | -1) {
    const index = videoClips.value.findIndex((clip) => clip.key === key)
    const slot = direction > 0 ? index + 2 : index - 1
    if (index < 0 || slot < 0 || slot > videoClips.value.length) return
    cut()
    moveVideo(index, slot)
  }

  // key の場面を、字幕ごと複製して、複製したほうを選ぶ
  function duplicate(key: string) {
    error.value = ''
    if (videoFull()) return
    const made = duplicateScene(toRaw(videoClips.value), toRaw(subtitles.value), key, newKey)
    if (!made) return
    cut()
    videoClips.value = made.clips
    subtitles.value = made.subtitles
    select(made.key)
    addedKey.value = made.key
  }

  // key のクリップの前のつなぎ目の切り替えの長さ（秒）を変える。null なら効果ごとの既定の長さ
  function setTransitionSeconds(key: string, seconds: number | null) {
    videoClips.value = videoClips.value.map((clip) => (clip.key === key ? { ...clip, transitionSeconds: seconds } : clip))
  }

  // つなぎ目の効果を変える。key はつなぎ目の後ろのクリップのキー
  function setTransition(key: string, transition: MovieTransition) {
    videoClips.value = videoClips.value.map((clip) => (clip.key === key ? { ...clip, transition } : clip))
  }

  // クリップを外す（段は、押し間違いで字幕ごと消えないよう、ここでは消さない）。つなぎ目を選んでいるなら、そのつなぎ目の効果を外す（カットに戻す）
  function remove(key: string) {
    if (trackIdOfKey(key) !== null) return
    const join = joinClipKey(key)
    if (join !== null) {
      setTransition(join, 'none')
      return
    }
    if (videoClips.value.some((clip) => clip.key === key)) changeScenes(videoClips.value.filter((clip) => clip.key !== key))
    audioClips.value = audioClips.value.filter((clip) => clip.key !== key)
    subtitles.value = subtitles.value.filter((clip) => clip.key !== key)
    fixedTexts.value = fixedTexts.value.filter((fixed) => fixedKey(fixed.role) !== key)
    // 消した場面の字幕を選んでいたときも、選択を外す
    settleView()
  }

  // 動画のもとの音を、すべて消す（場面ごとの大きさも無くす）。on が false なら、すべてそのままの大きさに戻す
  function muteAll(on: boolean) {
    originalVolume.value = on ? 0 : 1
    videoClips.value = videoClips.value.map((clip) => (clip.volume === null ? clip : { ...clip, volume: null }))
  }

  // 映像のトラックの、再生位置にかかっているクリップを、再生位置で2つに分ける
  function splitAtPlayhead() {
    splitAt(playhead.value)
  }

  // 映像のトラックの、at 秒にかかっているクリップを、そこで2つに分ける。分けたら後ろのほうを選ぶ
  function splitAt(at: number) {
    const found = videoAt(videoClips.value, at)
    if (!found) return
    const clip = videoClips.value[found.index]
    const parts = clip ? splitVideoClip(clip, found.offset) : null
    if (!parts) return
    const next = [...videoClips.value]
    next.splice(found.index, 1, ...parts)
    // 映像の見た目は変わらないので、字幕は動かさない
    videoClips.value = next
    select(parts[1].key)
  }

  // 再生位置で映像を分け、できたつなぎ目に切り替えの効果を入れる。
  // 再生位置がちょうどつなぎ目にあれば、分けずにそのつなぎ目に入れる。入れたつなぎ目を選んだ状態にする。
  // seconds は切り替えの長さ（秒）。null なら効果ごとの既定の長さ
  function splitWithTransition(transition: MovieTransition, seconds: number | null = null) {
    const found = videoAt(videoClips.value, playhead.value)
    if (!found) return
    const clip = videoClips.value[found.index]
    if (!clip) return
    // つなぎ目の後ろのクリップ。再生位置がクリップの頭・終わりにあれば、そこのつなぎ目を使う
    let after: VideoClip | undefined
    if (found.offset < MIN_CLIP_SECONDS) after = found.index > 0 ? clip : undefined
    else if (clip.seconds - found.offset < MIN_CLIP_SECONDS) after = videoClips.value[found.index + 1]
    else {
      const count = videoClips.value.length
      splitAtPlayhead()
      // 分けられなかったら（刻みにそろえると短すぎるなど）何もしない
      if (videoClips.value.length === count) return
      after = videoClips.value[found.index + 1]
    }
    if (!after) return
    setTransition(after.key, transition)
    setTransitionSeconds(after.key, seconds)
    select(joinKey(after.key))
  }

  function seek(seconds: number) {
    playhead.value = clamp(seconds, 0, Math.max(total.value, ...audioClips.value.map(audioEnd), ...subtitles.value.map(subtitleEnd), 0))
  }

  // ---- 元に戻す・やり直す

  function undo() {
    if (history.undo()) settleView()
  }

  function redo() {
    if (history.redo()) settleView()
  }

  // クリップが入れ替わったあと、選んでいたもの（クリップかつなぎ目）が無ければ選択を外し、再生位置を範囲に収める
  function settleView() {
    const found = selectedVideo.value ?? selectedAudio.value ?? selectedSubtitle.value ?? selectedFixed.value ?? selectedTrack.value ?? selectedJoin.value
    if (!found) selectedKey.value = null
    seek(playhead.value)
  }

  // ---- 作品を開いたあと

  // クリップの素材・動画のファイルがあるか確かめる。無くなっていても、クリップは残す。
  // 確かめられなかったもの（つながらないなど）は、前に分かっていたとおりにしておく
  async function checkSources() {
    const turn = ++checks
    const opened = session.value
    const known = missingUrls.value
    const results = await Promise.all(sourceUrls.value.map(async (url) => ({ url, exists: await fileExists(url) })))
    if (turn !== checks || opened !== session.value) return
    // 戻ってきたものは、無い間に取れなかったコマを取り直せるようにする
    for (const { url, exists } of results) if (exists && known.has(url)) forgetFailedFrames(url)
    missingUrls.value = new Set(results.filter(({ url, exists }) => exists === false || (exists === null && known.has(url))).map(({ url }) => url))
  }

  // − / + で、決まった段の次の倍率に移る
  function zoom(direction: 1 | -1) {
    zoomPercent.value = nextZoomPercent(zoomPercent.value, direction)
  }

  // 倍率（%）を入れて変える。範囲の外なら端に収める
  function setZoom(percent: number) {
    zoomPercent.value = clampZoomPercent(percent)
  }

  // ---- 依頼

  // 作品（projectId）を1本の動画にするのを依頼し、始まったジョブを返す。依頼できなければ、error に理由を出して null
  async function submit(projectId: string): Promise<MovieJob | null> {
    if (problem.value) return null
    const opened = session.value
    const edit = readEdit()
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/movies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...movieRequestBody({ ...edit, audioClips: shiftVoices(edit.videoClips, edit.subtitles, edit.audioClips) }), project_id: projectId }),
      })
      const body: unknown = await res.json().catch(() => null)
      if (res.ok) return body as MovieJob
      if (opened === session.value) error.value = t(errorMessage(body, res.status, { en: 'Making the movie', ja: '動画の作成' }))
    } catch {
      if (opened === session.value) error.value = t(CANNOT_CONNECT)
    } finally {
      if (opened === session.value) loading.value = false
    }
    return null
  }

  // タイムラインを空にする。返す関数は、「元に戻す」1回で空にする前に戻せる間だけ true を返す
  function clearAll(): () => boolean {
    cut()
    videoClips.value = []
    audioClips.value = []
    subtitles.value = []
    fixedTexts.value = []
    selectedKey.value = null
    playhead.value = 0
    insertPlace.value = null
    return history.markLatest()
  }

  return {
    session,
    videoClips,
    audioClips,
    subtitles,
    title,
    orientation,
    originalVolume,
    subtitleTracks,
    fixedTexts,
    selectedKey,
    addedKey,
    selectedVideo,
    selectedAudio,
    selectedSubtitle,
    selectedFixed,
    selectedTrack,
    writingTrack,
    selectedJoin,
    insertPlace,
    picking,
    misfitMedia,
    imageSeconds,
    playhead,
    pxPerSecond,
    zoomPercent,
    loading,
    busy,
    error,
    beats,
    uploadCount,
    total,
    candidates,
    problem,
    addCandidate,
    addCandidateById,
    addAsset,
    showStarted,
    repickRange,
    dismissMisfit,
    uploadFiles,
    dropFiles,
    uploadAudio,
    loadBeats,
    addBeat,
    addMusic,
    receiveScene,
    receiveMovie,
    receiveVoice,
    extendSubtitles,
    addSubtitle,
    insertSubtitle,
    nextSubtitle,
    pasteLines,
    joinToPrevious,
    applyLookToTrack,
    rememberLook,
    addFixedText,
    updateFixedText,
    muteAll,
    shiftScene,
    duplicate,
    addSubtitleTrack,
    updateSubtitleTrack,
    removeSubtitleTrack,
    usePlaceForTrack,
    select,
    updateVideo,
    updateAudio,
    updateSubtitle,
    moveVideo,
    remove,
    setTransition,
    setTransitionSeconds,
    splitWithTransition,
    splitAtPlayhead,
    seek,
    zoom,
    setZoom,
    submit,
    clearAll,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undo,
    redo,
    cutHistory: cut,
    missingUrls,
    sourceUrls,
    checkSources,
  }
}
