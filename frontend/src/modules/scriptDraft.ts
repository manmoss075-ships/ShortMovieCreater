// 保存してある台本と、その条件の読み方。
// 前の「台本」の画面がブラウザーに残していた書きかけも、作品に移すとき（movedDraft.ts）に読む。Vue も fetch も使わない

import type { Asset, Character, Scene, Script, ScriptDetails, VideoOrientation } from '../types/api.ts'
import { MAX_ASSETS } from './asset.ts'
import { choiceOr, isRecord, numberOr, openDraft, parseAsset, parseList, type Saved, textOf } from './savedDraft.ts'
import { emptyDetails } from './scenarioExample.ts'
import { emptyScene, SCENE_PURPOSE_IDS } from './script.ts'
import { MAX_SECONDS, ORIENTATIONS } from './video.ts'

// 前の画面の書きかけ
export type ScriptDraft = {
  theme: string
  durationSeconds: number
  orientation: VideoOrientation
  instructions: string
  details: ScriptDetails
  // 参考素材。並び順が番号
  assets: Asset[]
  script: Script | null
  // AIへの直しの指示（入力中のもの）と、場面の作り直しの欄
  revision: string
  sceneRevision: { index: number; text: string } | null
}

// 台本を作るときの長さの範囲と、文字数の上限。バックエンドの ScriptRequest・ScriptDetails と同じ値
export const MIN_SCRIPT_SECONDS = 5
export const MAX_THEME_LENGTH = 500
export const MAX_INSTRUCTIONS_LENGTH = 1000
const MAX_DETAIL_LENGTH = 300
// 1つの場面の長さの上限（秒）。桁違いの値だけを既定に戻す
const MAX_SCENE_SECONDS = 600

// 読めなければ null。形や範囲のおかしい項目は、捨てるか既定に戻す
export function parseScriptDraft(text: string): ScriptDraft | null {
  const saved = openDraft(text)
  if (!saved) return null
  const script = parseScript(saved.script)
  return {
    theme: textOf(saved.theme, MAX_THEME_LENGTH),
    durationSeconds: numberOr(saved.durationSeconds, MIN_SCRIPT_SECONDS, MAX_SECONDS, MAX_SECONDS),
    orientation: choiceOr(saved.orientation, ORIENTATIONS.map((option) => option.value), 'vertical'),
    instructions: textOf(saved.instructions, MAX_INSTRUCTIONS_LENGTH),
    details: parseDetails(saved.details),
    assets: parseReferences(saved.assets),
    script,
    revision: textOf(saved.revision, MAX_INSTRUCTIONS_LENGTH),
    sceneRevision: script ? parseSceneRevision(saved.sceneRevision, script) : null,
  }
}

export function parseDetails(value: unknown): ScriptDetails {
  const details = emptyDetails()
  if (!isRecord(value)) return details
  for (const key of Object.keys(details) as (keyof ScriptDetails)[]) details[key] = textOf(value[key], MAX_DETAIL_LENGTH)
  return details
}

// 参考素材。同じものは1つにまとめ、上限までにする
export function parseReferences(value: unknown): Asset[] {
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
