import { computed, ref, shallowRef, toRaw } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { assetName } from '../modules/asset.ts'
import { type ClipRange, PICK_RANGE_SECONDS } from '../modules/clipRange.ts'
import {
  type AudioClip,
  audioClipOf,
  audioEnd,
  clamp,
  clampZoomPercent,
  DEFAULT_IMAGE_SECONDS,
  type FixedText,
  joinClipKey,
  joinKey,
  MAX_MOVIE_AUDIO_CLIPS,
  MAX_MOVIE_SUBTITLES,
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
} from '../modules/movie.ts'
import { editSources, type MovieEdit, sameMovieEdit } from '../modules/movieEdit.ts'
import { emptyEdit } from '../modules/project.ts'
import type { Asset, BeatSummary, MovieJob, MovieTransition } from '../types/api.ts'
import { createEditHistory } from './useEditHistory.ts'
import { useLocale } from './useLocale.ts'
import { BeatLoadError, renderSavedBeat } from './useOverlayAudio.ts'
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
// 選んでいるクリップ（映像・音声・字幕）の key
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
type RangePick = {
  id: string
  url: string
  title: string
  seconds: number
  initial: ClipRange | null
  maxRanges: number
  done: (ranges: ClipRange[] | null) => void
}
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
function measureImage(url: string): Promise<MovieOrientation | null> {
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
  // 長い動画は、使うところを選んでもらってから、選んだ数だけのクリップにして足す（やめたら足さない）
  async function addAsset(asset: Asset, place?: Place) {
    error.value = ''
    const opened = session.value
    const name = t(assetName(asset))
    if (asset.kind === 'image') {
      if (videoFull()) return
      const media = await measureImage(asset.url)
      if (opened !== session.value) return
      pushVideos(
        [videoClipOf({ type: 'asset', assetId: asset.id, url: asset.url, title: name, kind: 'image', sourceSeconds: null }, imageSeconds.value)],
        media,
        place,
      )
      return
    }
    const measured = await measure(asset.url, asset.kind)
    if (opened !== session.value) return
    if (measured === null) {
      unreadable(name)
      return
    }
    const { seconds, media } = measured
    if (asset.kind === 'video') {
      if (videoFull()) return
      const whole = videoClipOf({ type: 'asset', assetId: asset.id, url: asset.url, title: name, kind: 'video', sourceSeconds: seconds })
      if (seconds <= PICK_RANGE_SECONDS) {
        pushVideos([whole], media, place)
        return
      }
      const ranges = await pickRanges({ url: asset.url, title: name, seconds, initial: null }, () =>
        videoFull() ? 0 : MAX_MOVIE_VIDEO_CLIPS - videoClips.value.length,
      )
      if (ranges && opened === session.value) pushVideos(ranges.map((range) => ({ ...rangedClip(whole, range), key: newKey('video') })), media, place)
      return
    }
    if (audioFull()) return
    history.cut()
    const clip = audioClipOf({ assetId: asset.id, url: asset.url, title: name, sourceSeconds: seconds }, place?.at ?? playhead.value)
    audioClips.value = [...audioClips.value, clip]
    selectedKey.value = clip.key
    addedKey.value = clip.key
    // 続けて足すものは、この音声の後ろに置く
    if (place) place.at = audioEnd(clip)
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
    history.cut()
    updateVideo(clip.key, rangedClip(current, range))
  }

  // 映像のクリップを、続けて足す（元に戻すときは1回で全部戻る）。
  // place があれば、その位置にいちばん近い境目に入れる（無ければ最後）。media は、もとの映像の向き
  function pushVideos(clips: VideoClip[], media: MovieOrientation | null, place?: Place) {
    const first = clips[0]
    const last = clips.at(-1)
    if (!first || !last) return
    // 長さを読み終えてから足すので、そのあいだにした別の操作とまとめない
    history.cut()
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
    videoClips.value = next
    selectedKey.value = first.key
    addedKey.value = first.key
    misfit.value = media && media !== orientation.value ? { key: first.key, media } : null
    // 続けて足すものは、このクリップの後ろに入れる
    if (place) place.at = (videoStarts(next)[slot + clips.length - 1] ?? 0) + last.seconds
  }

  // at 秒目（無ければ再生位置）に空の字幕を入れて選ぶ。入れられなければ、error に理由を出して null。
  // track を決めなければ、最後に使った段から順に空きを探し、どの段も埋まっていれば段を足して入れる
  function addSubtitle(at = playhead.value, track?: string): SubtitleClip | null {
    error.value = ''
    if (subtitles.value.length >= MAX_MOVIE_SUBTITLES) {
      error.value = t({ en: `Up to ${MAX_MOVIE_SUBTITLES} subtitles.`, ja: `字幕は${MAX_MOVIE_SUBTITLES}個までです。` })
      return null
    }
    const ids = subtitleTracks.value.map(({ id }) => id)
    const recent = ids.filter((id) => id === recentTrack.value)
    const order = track !== undefined ? [track] : [...recent, ...ids.filter((id) => id !== recentTrack.value)]
    let clip: SubtitleClip | null = null
    for (const id of order) clip ??= newSubtitleAt(subtitles.value, id, at)
    if (!clip && track !== undefined) {
      error.value = t({ en: 'There is no room for a subtitle here. Use another track.', ja: 'ここには字幕を入れる空きがありません。別の段に入れてください。' })
      return null
    }
    history.cut()
    if (!clip) {
      const added = addSubtitleTrack('text')
      clip = added && newSubtitleAt(subtitles.value, added.id, at)
    }
    if (!clip) return null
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

  function updateSubtitleTrack(next: SubtitleTrack) {
    subtitleTracks.value = subtitleTracks.value.map((track) => (track.id === next.id ? next : track))
  }

  // 段を、置いてある字幕ごと消す（最後の1段は消さない）。返す関数は、「元に戻す」1回で消す前に戻せる間だけ true を返す
  function removeSubtitleTrack(id: string): (() => boolean) | null {
    if (subtitleTracks.value.length < 2) return null
    history.cut()
    subtitleTracks.value = subtitleTracks.value.filter((track) => track.id !== id)
    subtitles.value = subtitles.value.filter((clip) => clip.track !== id)
    selectedKey.value = null
    return history.markLatest()
  }

  // 字幕の置く場所を、その段の場所にする。段のほかの字幕も、同じ場所にそろえる
  function usePlaceForTrack(clip: SubtitleClip) {
    const track = subtitleTracks.value.find(({ id }) => id === clip.track)
    if (!track || !clip.position) return
    updateSubtitleTrack({ ...track, position: clip.position })
    subtitles.value = subtitles.value.map((other) => (other.track === track.id ? { ...other, position: null } : other))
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

  // 画像・動画・音声をアップロードして（素材としても残る）、タイムラインに足す
  async function uploadFiles(files: File[], place?: Place) {
    error.value = ''
    busy.value = true
    const opened = session.value
    try {
      for (const file of files) {
        const asset = await saveFile(file, opened)
        if (!asset) return
        await addAsset(asset, place)
      }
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

  // 保存したビートのアレンジ全体を1回分だけ WAV に書き出し、音声の素材として保存して、再生位置に置く
  async function addBeat(beatId: string, place?: Place) {
    error.value = ''
    if (audioFull()) return
    busy.value = true
    const opened = session.value
    try {
      const file = await renderSavedBeat(beatId, () => ({ mode: 'repeat', times: 1 }))
      if (opened !== session.value) return
      const asset = await saveFile(file, opened)
      if (!asset) return
      uploadCount.value++
      await addAsset(asset, place)
    } catch (caught) {
      if (opened !== session.value) return
      error.value =
        caught instanceof BeatLoadError
          ? t(caught.reason)
          : t({
              en: 'Could not turn the beat into audio. Check that Docker is running and try again.',
              ja: 'ビートを音声にできませんでした。Docker が動いているか確かめて、もう一度試してください。',
            })
    } finally {
      if (opened === session.value) busy.value = false
    }
  }

  // ---- 直す

  function select(key: string | null) {
    selectedKey.value = key
    recentTrack.value = trackIdOfKey(key) ?? subtitles.value.find((clip) => clip.key === key)?.track ?? recentTrack.value
  }

  // key のクリップを、直した next に入れ替える
  function updateVideo(key: string, next: VideoClip) {
    videoClips.value = videoClips.value.map((clip) => (clip.key === key ? next : clip))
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
    videoClips.value = moveToSlot(videoClips.value, from, slot)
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
    videoClips.value = videoClips.value.filter((clip) => clip.key !== key)
    audioClips.value = audioClips.value.filter((clip) => clip.key !== key)
    subtitles.value = subtitles.value.filter((clip) => clip.key !== key)
    if (selectedKey.value === key) selectedKey.value = null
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
    videoClips.value = next
    selectedKey.value = parts[1].key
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
    selectedKey.value = joinKey(after.key)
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
    if (!selectedVideo.value && !selectedAudio.value && !selectedSubtitle.value && !selectedTrack.value && !selectedJoin.value) selectedKey.value = null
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

  // 作品（projectId）を1本の動画にするのを依頼し、始まったタスクを返す。依頼できなければ、error に理由を出して null
  async function submit(projectId: string): Promise<MovieJob | null> {
    if (problem.value) return null
    const opened = session.value
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/movies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...movieRequestBody(readEdit()), project_id: projectId }),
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
    history.cut()
    videoClips.value = []
    audioClips.value = []
    subtitles.value = []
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
    selectedKey,
    addedKey,
    selectedVideo,
    selectedAudio,
    selectedSubtitle,
    selectedTrack,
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
    repickRange,
    dismissMisfit,
    uploadFiles,
    loadBeats,
    addBeat,
    addSubtitle,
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
    cutHistory: history.cut,
    missingUrls,
    sourceUrls,
    checkSources,
  }
}
