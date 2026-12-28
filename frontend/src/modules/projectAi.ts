// 作品の中で使うAIの、保存する形と計算。Vue も fetch も使わない。
// 作品には、編集の中身（MovieEdit）とは別に、動画を作ってもらうための台本（ProjectScript）と、
// AIに頼んで待っているもの（AiWait）を残す。待っているものは、ページを閉じても、次に開いたときに受け取る

import type { Asset, ProjectInput, Scene, Script, ScriptDetails, VideoOrientation } from '../types/api.ts'
import { MAX_ASSETS, videoReferenceProblem } from './asset.ts'
import type { Localized } from './i18n.ts'
import { MAX_SUBTITLE_LENGTH, MIN_CLIP_SECONDS, snap, snapDown, type SubtitleClip, type VideoClip } from './movie.ts'
import type { MovieEdit } from './movieEdit.ts'
import { choiceOr, isFileId, isRecord, numberOr, parseAsset, parseList, type Saved, textOf, within } from './savedDraft.ts'
import { emptyDetails } from './scenarioExample.ts'
import { scriptProblem, totalSeconds } from './script.ts'
import { MAX_INSTRUCTIONS_LENGTH, MAX_THEME_LENGTH, MIN_SCRIPT_SECONDS, parseDetails, parseScript } from './scriptDraft.ts'
import { canGenerate, MAX_SECONDS, MIN_SECONDS, ORIENTATIONS } from './video.ts'
import type { SpeechTarget } from './voice.ts'

// ---- 動画を作ってもらうための台本

// 動画の声。none なら声を入れない（音楽や環境音は入る）
export const VOICES = ['female', 'male', 'none'] as const
export type VoiceChoice = (typeof VOICES)[number]

// 項目を足すときは、ここと、下の newProjectScript()・parseProjectScript() に足す
export type ProjectScript = {
  // 作ってほしい動画（作品の一覧で書いた文）
  theme: string
  durationSeconds: number
  instructions: string
  details: ScriptDetails
  // AIに見せる参考素材（画像・動画）。並び順が「参考1」「参考2」…の番号になる。台本にも動画にも、同じ順で渡す
  assets: Asset[]
  // 台本。まだ作っていなければ null
  script: Script | null
  // 台本を書いたときの向き。場面の構図は、この向きに合わせてある
  orientation: VideoOrientation
  voice: VoiceChoice
  // AIへの直しの指示（入力中のもの）
  revision: string
}

export function newProjectScript(theme: string, orientation: VideoOrientation): ProjectScript {
  return { theme, durationSeconds: MAX_SECONDS, instructions: '', details: emptyDetails(), assets: [], script: null, orientation, voice: 'female', revision: '' }
}

// 読めなければ null。形や範囲のおかしい項目は既定に戻す
export function parseProjectScript(value: unknown): ProjectScript | null {
  if (!isRecord(value)) return null
  const base = newProjectScript(textOf(value.theme, MAX_THEME_LENGTH), 'vertical')
  return {
    ...base,
    durationSeconds: numberOr(value.durationSeconds, MIN_SCRIPT_SECONDS, MAX_SECONDS, base.durationSeconds),
    instructions: textOf(value.instructions, MAX_INSTRUCTIONS_LENGTH),
    details: parseDetails(value.details),
    assets: parseReferences(value.assets),
    script: parseScript(value.script),
    orientation: choiceOr(value.orientation, ORIENTATIONS.map((option) => option.value), base.orientation),
    voice: choiceOr(value.voice, VOICES, base.voice),
    revision: textOf(value.revision, MAX_INSTRUCTIONS_LENGTH),
  }
}

// 参考素材。同じものは1つにまとめ、上限までにする
function parseReferences(value: unknown): Asset[] {
  const assets = parseList(value, (item) => parseAsset(item, ['image', 'video']))
  return assets.filter((asset, index) => assets.findIndex(({ id }) => id === asset.id) === index).slice(0, MAX_ASSETS)
}

// 「映像」（visual_description）は、動画を作るAIには渡らない。直したら、AIに渡す video_prompt の後ろに、
// こちらを優先するよう書き添える。もう一度直したら、書き添えたところだけを替える
const PRIORITY = '\n\nMost important, overriding anything above: '

export function withVisual(scene: Scene, text: string): Scene {
  // 手で足した場面は、「映像」がそのまま video_prompt になっている
  const own = scene.video_prompt === scene.visual_description
  const base = own ? '' : (scene.video_prompt.split(PRIORITY)[0] ?? '')
  return { ...scene, visual_description: text, video_prompt: base === '' ? text : text.trim() === '' ? base : base + PRIORITY + text.trim() }
}

// 読み上げる文を直す。字幕が同じ文だったなら、字幕も直す
export function withNarration(scene: Scene, text: string): Scene {
  return { ...scene, narration: text, subtitle: scene.subtitle === scene.narration ? text : scene.subtitle }
}

// この台本で動画を頼めない理由。頼めるなら null
export function videoProblem({ script, voice, assets }: Pick<ProjectScript, 'script' | 'voice' | 'assets'>): Localized | null {
  if (!script) return { en: 'There is no script yet.', ja: '台本がまだありません。' }
  const blank = script.scenes.findIndex((scene) => scene.video_prompt.trim() === '')
  if (blank >= 0) return { en: `Describe the picture of scene ${blank + 1}.`, ja: `場面${blank + 1}の「映像」を書いてください。` }
  // 声を入れないなら、読み上げる文は要らない
  const silent = { ...script, scenes: script.scenes.map((scene) => ({ ...scene, narration: scene.narration || '-' })) }
  const problem = scriptProblem(voice === 'none' ? silent : script)
  if (problem) return problem
  const seconds = totalSeconds(script)
  if (canGenerate(movieSeconds(script))) return videoReferenceProblem(assets, movieSeconds(script))
  return {
    en: `The AI can make ${MIN_SECONDS} to ${MAX_SECONDS} seconds at once. This script is ${seconds} seconds. Change the scene lengths.`,
    ja: `AIが1回で作れるのは${MIN_SECONDS}〜${MAX_SECONDS}秒です。この台本は合計${seconds}秒なので、場面の長さを変えてください。`,
  }
}

// 作る動画の長さ（秒）。AIは整数の秒しか受け付けないので丸める。バックエンド（Python の round）と同じく、ちょうど半分は偶数にする
export function movieSeconds(script: Script): number {
  const total = totalSeconds(script)
  const floor = Math.floor(total)
  if (total - floor !== 0.5) return Math.round(total)
  return floor % 2 === 0 ? floor : floor + 1
}

// ---- できた動画を、場面に分ける

export type MovieScene = { seconds: number; subtitle: string }

export function movieScenes(script: Script): MovieScene[] {
  return script.scenes.map((scene) => ({ seconds: Number(scene.seconds) || 0, subtitle: scene.subtitle.trim().slice(0, MAX_SUBTITLE_LENGTH) }))
}

// 最後の場面が、合わせたあとにこれより短くなるなら、すべての場面を同じ割合で縮める（秒）
const MIN_LAST_SECONDS = 0.5

// 長さ total 秒の動画の、場面ごとの使うところ。台本の秒数で区切り、合計との違いは最後の場面で合わせる
export function movieParts(scenes: MovieScene[], total: number): { start: number; seconds: number; subtitle: string }[] {
  const end = snapDown(total)
  const planned = scenes.reduce((sum, scene) => sum + scene.seconds, 0)
  const before = planned - (scenes.at(-1)?.seconds ?? 0)
  const scale = planned > 0 && before > end - MIN_LAST_SECONDS ? end / planned : 1
  const parts: { start: number; seconds: number; subtitle: string }[] = []
  let sum = 0
  let start = 0
  for (const [index, scene] of scenes.entries()) {
    sum += scene.seconds * scale
    const stop = index === scenes.length - 1 ? end : Math.min(snap(sum), end)
    const seconds = snap(stop - start)
    // 短すぎて場面にできないものは、次の場面に含める
    if (seconds < MIN_CLIP_SECONDS) continue
    parts.push({ start, seconds, subtitle: scene.subtitle })
    start = stop
  }
  return parts
}

// ---- 1つの場面だけを作る

// 長さ seconds 秒の場面のために、AIに頼む長さ（秒）。長すぎて作れなければ null。
// 整数の秒でしか頼めず、3秒より短くもできないので、長めに作って先頭を使う
export function sceneAiSeconds(seconds: number): number | null {
  const wanted = Math.max(MIN_SECONDS, Math.ceil(seconds - 1e-6))
  return wanted <= MAX_SECONDS ? wanted : null
}

// 1つの場面だけの動画を頼む台本
export function sceneScript(text: string, seconds: number): Script {
  const prompt = text.trim()
  return {
    title: prompt.replace(/\s+/g, ' ').slice(0, 60),
    theme: '',
    visual_style: '',
    characters: [],
    scenes: [
      {
        seconds,
        scene_purpose: 'development',
        narration: '',
        subtitle: '',
        visual_description: prompt,
        subject: '',
        action: '',
        environment: '',
        camera: '',
        visual_style: '',
        video_prompt: prompt,
      },
    ],
  }
}

// ---- AIに頼んで、待っているもの

// ticket は依頼の番号（request_id）、at は頼んだ日時（ISO 8601）。
// 場面・字幕は、画面では key で指す。key は作品を開くたびに付け直すので、保存するときは並びの番号に直す。
// 待っている間に消えたものの key は、作品を開き直すと '' になる
export type AiWait = { ticket: string; at: string } & (
  | { kind: 'movie'; scenes: MovieScene[] }
  | { kind: 'scene'; key: string }
  | { kind: 'voice'; targets: SpeechTarget[] }
)

export function newTicket(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

type SavedScene = { index: number; url: string }
type SavedLine = { index: number; text: string; start: number }

function savedWait(wait: AiWait, edit: MovieEdit): Record<string, unknown> {
  const { ticket, at, kind } = wait
  if (kind === 'movie') return { ticket, at, kind, scenes: wait.scenes }
  if (kind === 'scene') {
    const index = edit.videoClips.findIndex((clip) => clip.key === wait.key)
    return { ticket, at, kind, scene: { index, url: edit.videoClips[index]?.source.url ?? '' } satisfies SavedScene }
  }
  const lines = wait.targets.map(({ key, text, start }): SavedLine => ({ index: edit.subtitles.findIndex((clip) => clip.key === key), text, start }))
  return { ticket, at, kind, lines }
}

const MAX_WAIT_SECONDS = 6 * 60 * 60

function parseWait(value: Saved, edit: MovieEdit): AiWait | null {
  if (!isFileId(value.ticket) || typeof value.at !== 'string') return null
  const base = { ticket: value.ticket, at: value.at }
  if (value.kind === 'movie') {
    const scenes = parseList(value.scenes, (scene): MovieScene | null =>
      within(scene.seconds, 0, MAX_WAIT_SECONDS) ? { seconds: scene.seconds, subtitle: textOf(scene.subtitle, MAX_SUBTITLE_LENGTH) } : null,
    )
    return scenes.length > 0 ? { ...base, kind: 'movie', scenes } : null
  }
  if (value.kind === 'scene') return { ...base, kind: 'scene', key: sceneKeyOf(value.scene, edit.videoClips) }
  if (value.kind !== 'voice') return null
  const targets = parseList(value.lines, (line): SpeechTarget | null => {
    if (typeof line.text !== 'string' || !within(line.start, 0, MAX_WAIT_SECONDS)) return null
    return { key: subtitleKeyOf(line, edit.subtitles), text: line.text, start: line.start }
  })
  return targets.length > 0 ? { ...base, kind: 'voice', targets } : null
}

function at<T>(list: T[], index: unknown): T | undefined {
  return typeof index === 'number' && index >= 0 ? list[index] : undefined
}

// 番号の場面が、頼んだときと同じ映像でなければ（読めないクリップが除かれたなど）、同じ映像の場面が1つだけならそれにする
function sceneKeyOf(value: unknown, clips: VideoClip[]): string {
  if (!isRecord(value) || value.index === -1) return ''
  const clip = at(clips, value.index)
  if (clip && clip.source.url === value.url) return clip.key
  const same = clips.filter((item) => item.source.url === value.url)
  return same.length === 1 ? (same[0]?.key ?? '') : ''
}

// 字幕は、待っている間に直していることがあるので、番号だけで決める
function subtitleKeyOf(line: Saved, subtitles: SubtitleClip[]): string {
  return at(subtitles, line.index)?.key ?? ''
}

// ---- 作品と一緒に保存する形

export type ProjectAi = { script: ProjectScript | null; waits: AiWait[] }

export function savedAi(ai: ProjectAi, edit: MovieEdit): Pick<ProjectInput, 'ai_script' | 'ai_waits'> {
  return {
    ...(ai.script ? { ai_script: { ...ai.script } } : {}),
    ...(ai.waits.length > 0 ? { ai_waits: ai.waits.map((wait) => savedWait(wait, edit)) } : {}),
  }
}

// edit は、同じ作品の、読んだばかりの編集の状態（key が付いているもの）
export function parseAi(content: Pick<ProjectInput, 'ai_script' | 'ai_waits'>, edit: MovieEdit): ProjectAi {
  return { script: parseProjectScript(content.ai_script), waits: parseList(content.ai_waits, (wait) => parseWait(wait, edit)) }
}
