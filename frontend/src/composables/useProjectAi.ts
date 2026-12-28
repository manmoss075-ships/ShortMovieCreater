import { ref, watch } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import { movieCandidateOf, type SubtitleClip } from '../modules/movie.ts'
import { type AiWait, movieParts, newTicket, sceneScript } from '../modules/projectAi.ts'
import { videoName } from '../modules/video.ts'
import { speechScript, voiceOverrun, type VoiceTone } from '../modules/voice.ts'
import type { AiResult, Asset, NarrationVoice, NarrationJob, Video, VideoJob } from '../types/api.ts'
import type { AiReason } from './useAiConfirm.ts'
import { useEditorPanels } from './useEditorPanels.ts'
import { setJobPlace } from './useJobPlaces.ts'
import { useJobs } from './useJobs.ts'
import { measure, useMovieEditor } from './useMovieEditor.ts'
import { useProjectAiState } from './useProjectAiState.ts'
import { useProjectEditor } from './useProjectEditor.ts'
import { useUndoNotice } from './useUndoNotice.ts'

// 開いている作品から、AIに動画・読み上げを頼み、できたら受け取って作品に入れる。
// 頼む前に、待っているもの（AiWait）を作品と一緒に保存しておくので、画面を閉じても、次に開いたときに受け取れる。
// 受け取ったことも、入れたものと同じ1回の保存で残すので、2回入ることはない

// できたかを聞く間隔（ミリ秒）
const POLL_MS = 3000
// 頼んでからこれより経っても記録が無ければ、失われたものとする（ミリ秒）
const LOST_MS = 60_000

const { session, picking, orientation, subtitles, audioClips, receiveScene, receiveMovie, receiveVoice, extendSubtitles, addCandidate, addAsset, undo } =
  useMovieEditor()
const { openId, phase, saveState, saveNow, receive } = useProjectEditor()
const { waits, asking, setAsking, addWait, removeWait } = useProjectAiState()
const { aiPanel } = useEditorPanels()
const { trackJob } = useJobs()
const { show: showUndo } = useUndoNotice()

// ---- 知らせ。閉じるまで残す

export type AiNotice = { id: string; message: Localized; reason: AiReason | null; action: { label: Localized; run: () => void } | null }
const notices = ref<AiNotice[]>([])

function notify(message: Localized, reason: AiReason | null = null, action: AiNotice['action'] = null) {
  notices.value = [...notices.value, { id: newTicket(), message, reason, action }]
}

function closeNotice(id: string) {
  notices.value = notices.value.filter((notice) => notice.id !== id)
}

watch(session, () => (notices.value = []), { flush: 'sync' })

// ---- 頼む

const NOT_SAVED: Localized = {
  en: 'Not requested, because your changes could not be saved yet.',
  ja: '変更を保存できていないので、頼みませんでした。',
}
const CONFLICT: Localized = {
  en: 'Not requested, because the project was changed on another screen. Reload it first.',
  ja: '別の画面で変更されているので、頼みませんでした。先に読み込み直してください。',
}

async function resultOf(ticket: string): Promise<AiResult | null> {
  try {
    const res = await fetch(`/api/ai/requests/${ticket}`)
    return res.ok ? ((await res.json()) as AiResult) : null
  } catch {
    return null
  }
}

// wait を作品に残してから、path に頼む。頼めなければ、その理由を返す
async function ask(wait: AiWait, path: string, body: Record<string, unknown>, what: Localized): Promise<AiReason | null> {
  const { ticket } = wait
  const projectId = openId.value
  addWait(wait)
  setAsking(ticket, true)
  try {
    // 保存できたら、その間に別の作品を開いていても、確かめて押したものなので頼む
    if (!(await saveNow())) {
      removeWait(ticket)
      return saveState.value === 'conflict' ? CONFLICT : NOT_SAVED
    }
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, request_id: ticket }),
    }).catch(() => null)
    const answer: unknown = await res?.json().catch(() => null)
    if (res?.ok && answer) {
      const job = answer as VideoJob | NarrationJob
      if (projectId !== null) setJobPlace(job.id, { projectId, ticket })
      trackJob(job)
      return null
    }
    // 返事を受け取れなかった。届いていたら、もう一度頼むと2回分の料金がかかるので、確かめる
    if (!res || res.ok || res.status >= 500) {
      const result = await resultOf(ticket)
      if (!result || result.status !== null) return null
    }
    removeWait(ticket)
    return res && !res.ok ? errorMessage(answer, res.status, what) : CANNOT_CONNECT
  } finally {
    setAsking(ticket, false)
    schedule(POLL_MS)
  }
}

function newWait(): { ticket: string; at: string } {
  return { ticket: newTicket(), at: new Date().toISOString() }
}

export const MAKING_VIDEO: Localized = { en: 'Making the video', ja: '動画' }

// 台本から作る動画を頼む（useProjectScript）
export function askMovie(scenes: Extract<AiWait, { kind: 'movie' }>['scenes'], body: Record<string, unknown>): Promise<AiReason | null> {
  return ask({ ...newWait(), kind: 'movie', scenes }, '/api/videos', body, MAKING_VIDEO)
}

// key の場面の映像を、text から作るよう頼む。声と字幕は入れない
function askScene(key: string, text: string, seconds: number): Promise<AiReason | null> {
  return ask(
    { ...newWait(), kind: 'scene', key },
    '/api/videos',
    { script: sceneScript(text, seconds), orientation: orientation.value, subtitles: false, voice_over: false },
    MAKING_VIDEO,
  )
}

// 字幕（時間の順）の読み上げを、1本の音声にするよう頼む
function askVoice(targets: SubtitleClip[], voice: NarrationVoice, tone: VoiceTone, title: string): Promise<AiReason | null> {
  const script = speechScript(title, targets, tone)
  const waiting = targets.map((clip, index) => ({ key: clip.key, text: clip.text.trim(), start: script.lines[index]?.start_seconds ?? 0 }))
  return ask({ ...newWait(), kind: 'voice', targets: waiting }, '/api/narrations', { script, voice }, { en: 'Reading the subtitles', ja: '読み上げの音声' })
}

// 待つのをやめる。頼んだものは止められず、できたものは残る
function stopWaiting(ticket: string) {
  removeWait(ticket)
  void saveNow()
}

// ---- 受け取る

// 掴んで動かしている途中（動かしているものが入れ替わらないよう、離すまで待つ）
let pressing = false
window.addEventListener('pointerdown', () => (pressing = true), true)
for (const name of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(name, () => (pressing = false), true)

function canReceive(): boolean {
  return phase.value === 'ready' && document.visibilityState === 'visible' && saveState.value !== 'conflict'
}

let timer: ReturnType<typeof setTimeout> | undefined
let polling = false

function schedule(delay: number) {
  clearTimeout(timer)
  if (waits.value.length > 0 && canReceive()) timer = setTimeout(() => void poll(), delay)
}

async function poll() {
  if (polling) return
  polling = true
  try {
    for (const wait of waits.value) if (canReceive()) await check(wait)
  } finally {
    polling = false
    schedule(POLL_MS)
  }
}

// 開いた・戻ってきた・読み込み直したら、すぐ聞く
watch([phase, session, () => saveState.value === 'conflict'], () => schedule(0))
document.addEventListener('visibilitychange', () => schedule(0))

const WHAT: Record<AiWait['kind'], Localized> = {
  movie: { en: 'The AI video could not be made.', ja: 'AIの動画を作れませんでした。' },
  scene: { en: 'The AI scene could not be made.', ja: 'AIの場面を作れませんでした。' },
  voice: { en: 'The voice could not be made.', ja: '読み上げの声を作れませんでした。' },
}
const LOST: Localized = {
  en: 'Its record is gone (the app was restarted, or it was stopped). If you still need it, ask again.',
  ja: '頼んだ記録が無くなっています（アプリを起動し直した、途中でやめたなど）。まだ要るなら、もう一度頼んでください。',
}

function has(ticket: string): boolean {
  return waits.value.some((wait) => wait.ticket === ticket)
}

async function check(wait: AiWait) {
  const opened = session.value
  if (asking.value.has(wait.ticket)) return
  const result = await resultOf(wait.ticket)
  if (!result || opened !== session.value || !has(wait.ticket) || asking.value.has(wait.ticket)) return
  if (result.status === 'running') return
  if (result.status === 'done' && (result.video || result.asset)) {
    if (!pressing && !picking.value) await take(wait, result)
    return
  }
  if (result.status === null && Date.now() - Date.parse(wait.at) < LOST_MS) return
  // ほかのタブが先に片付けていたら、同じことを2回知らせない
  if (await receive(() => removeWait(wait.ticket))) notify(WHAT[wait.kind], result.status === null ? LOST : result.error)
}

// できたものを作品に入れる
async function take(wait: AiWait, { video, asset, speech_lines: lines }: AiResult) {
  const opened = session.value
  const file = video ?? asset
  if (!file) return
  const seconds = (await measure(file.url, video ? 'video' : 'audio'))?.seconds ?? video?.duration_seconds ?? null
  if (opened !== session.value || pressing || !has(wait.ticket)) return
  // 入れたあとに出す知らせ。保存を確かめてから出す
  let tell: () => void = () => {}
  const received = await receive(() => {
    removeWait(wait.ticket)
    if (seconds === null) tell = () => notify(WHAT[wait.kind], { en: 'The file could not be read.', ja: 'できたファイルを読み込めませんでした。' })
    else if (video && wait.kind !== 'voice') tell = wait.kind === 'scene' ? takeScene(wait.key, video, seconds) : takeMovie(wait.scenes, video, seconds)
    else if (asset && wait.kind === 'voice') tell = takeVoice(wait, asset, seconds, lines)
  })
  if (received) tell()
}

function sourceOf(video: Video, seconds: number) {
  return { type: 'video' as const, videoId: video.id, url: video.url, title: videoName(video), sourceSeconds: seconds }
}

function tellUndo(message: Localized, isLatest: () => boolean): () => void {
  return () =>
    showUndo(message, {
      undo: () => {
        undo()
        return null
      },
      stale: () => !isLatest(),
    })
}

function takeScene(key: string, video: Video, seconds: number): () => void {
  const isLatest = receiveScene(key, sourceOf(video, seconds))
  if (isLatest) return tellUndo({ en: 'Replaced the scene with the AI video', ja: 'AIが作った映像に、場面を入れ替えました' }, isLatest)
  return () =>
    notify(
      {
        en: 'The scene for this AI video was deleted, so nothing was replaced. The video is kept.',
        ja: 'AIの映像ができましたが、入れる場面が消されているので、入れ替えませんでした。動画は残してあります。',
      },
      null,
      { label: { en: 'Add as a scene', ja: '場面として足す' }, run: () => void addCandidate(movieCandidateOf(video)) },
    )
}

function takeMovie(scenes: Extract<AiWait, { kind: 'movie' }>['scenes'], video: Video, seconds: number): () => void {
  const isLatest = receiveMovie(sourceOf(video, seconds), movieParts(scenes, seconds), video.orientation)
  if (isLatest) {
    if (aiPanel.value === 'script') aiPanel.value = null
    return tellUndo({ en: 'Added the AI video as scenes and subtitles', ja: 'AIの動画を、場面と字幕に分けて入れました' }, isLatest)
  }
  return () =>
    notify(
      { en: 'The AI video is ready, but there is no room for more scenes. The video is kept.', ja: 'AIの動画ができましたが、場面の数の上限を超えるので、入れませんでした。動画は残してあります。' },
      null,
      { label: { en: 'Add as one scene', ja: '1つの場面として足す' }, run: () => void addCandidate(movieCandidateOf(video)) },
    )
}

function takeVoice(wait: Extract<AiWait, { kind: 'voice' }>, asset: Asset, seconds: number, lines: AiResult['speech_lines']): () => void {
  const placed = receiveVoice(asset, seconds, wait.ticket, wait.targets, lines)
  const place = { label: { en: 'Place at the playhead', ja: '再生位置に置く' }, run: () => void addAsset(asset) }
  if (placed === 'gone') {
    return () =>
      notify({ en: 'The voice is ready, but its subtitles were deleted. The sound is kept in your assets.', ja: '読み上げの声ができましたが、字幕が消されているので、置きませんでした。音声は素材に残してあります。' }, null, place)
  }
  if (placed === 'full') {
    return () =>
      notify({ en: 'The voice is ready, but there is no room for more sounds. It is kept in your assets.', ja: '読み上げの声ができましたが、音声の数の上限を超えるので、置きませんでした。音声は素材に残してあります。' }, null, place)
  }
  const tellPlaced = tellUndo({ en: 'Placed the voice', ja: '読み上げの声を入れました' }, placed.isLatest)
  return () => {
    tellPlaced()
    if (placed.moved) {
      notify({
        en: 'Some subtitles were moved while the voice was being made, so the voice and the text are out of step there.',
        ja: '声を作っている間に字幕の時間が変わったので、声と字幕の時間がずれているところがあります。',
      })
    }
    const long = subtitles.value.filter((clip) => placed.keys.has(clip.key) && voiceOverrun(clip, audioClips.value) > 0)
    if (long.length > 0) {
      const keys = new Set(long.map((clip) => clip.key))
      notify(
        { en: `The voice is longer than the text in ${long.length} subtitle(s).`, ja: `声のほうが長い字幕が${long.length}つあります。声の終わりまで字幕を出しますか？` },
        null,
        { label: { en: 'Extend the subtitles', ja: '字幕を延ばす' }, run: () => extendSubtitles(keys) },
      )
    }
  }
}

export function useProjectAi() {
  return { notices, closeNotice, askScene, askVoice, stopWaiting }
}
