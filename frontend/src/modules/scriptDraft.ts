// Scenario の書きかけ（入力と、手直し中の台本）を、ブラウザーに残す形。Vue も fetch も使わない

import type { Asset, Character, Scene, Script, ScriptDetails, VideoOrientation } from '../types/api.ts'
import { MAX_ASSETS } from './asset.ts'
import { choiceOr, isFileId, isRecord, numberOr, openDraft, parseAsset, parseList, type Saved, serializeDraft, textOf } from './savedDraft.ts'
import { emptyDetails } from './scenarioExample.ts'
import { emptyScene, SCENE_PURPOSE_IDS } from './script.ts'
import { MAX_SECONDS, ORIENTATIONS } from './video.ts'

// 項目を足すときは、ここと、下の emptyScriptDraft()・parseScriptDraft() と、useScriptForm の readDraft()・writeDraft() に足す
export type ScriptDraft = {
  theme: string
  durationSeconds: number
  orientation: VideoOrientation
  instructions: string
  details: ScriptDetails
  // 参考素材。並び順が番号
  assets: Asset[]
  script: Script | null
  // 開いている（上書き保存する）保存した台本のID。まだ保存していなければ null
  savedId: string | null
  // AIへの直しの指示（入力中のもの）と、これまで出した指示
  revision: string
  revisionHistory: string[]
  // 場面の作り直しの欄
  sceneRevision: { index: number; text: string } | null
}

// 台本を作るときの長さの範囲と、文字数の上限。バックエンドの ScriptRequest・ScriptDetails と同じ値
export const MIN_SCRIPT_SECONDS = 5
export const MAX_THEME_LENGTH = 500
export const MAX_INSTRUCTIONS_LENGTH = 1000
const MAX_DETAIL_LENGTH = 300
// 1つの場面の長さの上限（秒）。桁違いの値だけを既定に戻す
const MAX_SCENE_SECONDS = 600

// 最初の状態。何も入力していない
export function emptyScriptDraft(): ScriptDraft {
  return {
    theme: '',
    // 1回で動画にできる上限
    durationSeconds: MAX_SECONDS,
    orientation: 'vertical',
    instructions: '',
    details: emptyDetails(),
    assets: [],
    script: null,
    savedId: null,
    revision: '',
    revisionHistory: [],
    sceneRevision: null,
  }
}

export function serializeScriptDraft(draft: ScriptDraft): string {
  return serializeDraft(draft)
}

// 読めなければ null。形や範囲のおかしい項目は、捨てるか既定に戻す
export function parseScriptDraft(text: string): ScriptDraft | null {
  const saved = openDraft(text)
  if (!saved) return null
  const base = emptyScriptDraft()
  const script = parseScript(saved.script)
  return {
    theme: textOf(saved.theme, MAX_THEME_LENGTH),
    durationSeconds: numberOr(saved.durationSeconds, MIN_SCRIPT_SECONDS, MAX_SECONDS, base.durationSeconds),
    orientation: choiceOr(saved.orientation, ORIENTATIONS.map((option) => option.value), base.orientation),
    instructions: textOf(saved.instructions, MAX_INSTRUCTIONS_LENGTH),
    details: parseDetails(saved.details),
    assets: parseAssets(saved.assets),
    script,
    // 台本が読めなければ、上書きする中身も無い
    savedId: script && isFileId(saved.savedId) ? saved.savedId : null,
    revision: textOf(saved.revision, MAX_INSTRUCTIONS_LENGTH),
    revisionHistory: Array.isArray(saved.revisionHistory) ? saved.revisionHistory.filter((item) => typeof item === 'string') : [],
    sceneRevision: script ? parseSceneRevision(saved.sceneRevision, script) : null,
  }
}

export function parseDetails(value: unknown): ScriptDetails {
  const details = emptyDetails()
  if (!isRecord(value)) return details
  for (const key of Object.keys(details) as (keyof ScriptDetails)[]) details[key] = textOf(value[key], MAX_DETAIL_LENGTH)
  return details
}

// 同じ素材が2つあれば、前のものだけにする
function parseAssets(value: unknown): Asset[] {
  const assets = parseList(value, (item) => parseAsset(item, ['image', 'video']))
  return assets.filter((asset, index) => assets.findIndex((item) => item.id === asset.id) === index).slice(0, MAX_ASSETS)
}

// 場面が1つも無い台本は、読めないものとして扱う（バックエンドの Script は1つ以上）
export function parseScript(value: unknown): Script | null {
  if (!isRecord(value)) return null
  const scenes = parseList(value.scenes, parseScene)
  if (scenes.length === 0) return null
  return {
    title: textOf(value.title),
    theme: textOf(value.theme),
    visual_style: textOf(value.visual_style),
    characters: parseList(value.characters, (item): Character => ({ name: textOf(item.name), appearance: textOf(item.appearance) })),
    scenes,
  }
}

function parseScene(value: Saved): Scene {
  const base = emptyScene()
  return {
    seconds: numberOr(value.seconds, 0, MAX_SCENE_SECONDS, base.seconds),
    scene_purpose: choiceOr(value.scene_purpose, SCENE_PURPOSE_IDS, base.scene_purpose),
    narration: textOf(value.narration),
    subtitle: textOf(value.subtitle),
    visual_description: textOf(value.visual_description),
    subject: textOf(value.subject),
    action: textOf(value.action),
    environment: textOf(value.environment),
    camera: textOf(value.camera),
    visual_style: textOf(value.visual_style),
    video_prompt: textOf(value.video_prompt),
  }
}

function parseSceneRevision(value: unknown, script: Script): ScriptDraft['sceneRevision'] {
  if (!isRecord(value)) return null
  const index = script.scenes.findIndex((_, i) => i === value.index)
  return index < 0 ? null : { index, text: textOf(value.text, MAX_INSTRUCTIONS_LENGTH) }
}
