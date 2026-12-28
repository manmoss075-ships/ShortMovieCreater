import type { Character, Scene, ScenePurpose, Script } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 台本の各欄の説明。画面の欄の下に出す
export type ScriptField =
  | 'title'
  | 'theme'
  | 'visualStyle'
  | 'characters'
  | 'seconds'
  | 'scenePurpose'
  | 'narration'
  | 'subtitle'
  | 'visualDescription'
  | 'subject'
  | 'action'
  | 'environment'
  | 'camera'
  | 'sceneStyle'
  | 'videoPrompt'

export const FIELD_HELP: Record<ScriptField, Localized> = {
  title: {
    en: 'The title of the video. It is given to the video AI as a hint about the content (it does not appear on screen).',
    ja: '動画の題名です。内容の手がかりとして動画を作るAIに渡します（画面には映りません）。',
  },
  theme: {
    en: 'What the whole video is about, in one sentence.',
    ja: '動画全体で伝えることを1文で書きます。',
  },
  visualStyle: {
    en: 'The look shared by every scene: realism, lighting, colors, texture, era and world. Every scene follows it.',
    ja: 'どの場面にも共通の映像のスタイルです（リアルさ・照明・色調・質感・時代・世界観）。各場面はこれにそろえます。',
  },
  characters: {
    en: 'People (or things) that appear in several scenes. Their look is passed to the video AI so it stays the same in every scene.',
    ja: '複数の場面に出る人物（や物）です。見た目を動画を作るAIに渡し、どの場面でも同じ見た目にそろえます。',
  },
  seconds: {
    en: 'How many seconds this scene lasts. The scenes add up to the length of the video.',
    ja: 'この場面が続く秒数です。全場面の合計が動画の長さになります。',
  },
  scenePurpose: {
    en: 'The role of this scene in the whole video.',
    ja: 'この場面が動画全体の中で担う役割です。',
  },
  narration: {
    en: 'What the narrator reads in this scene, word for word.',
    ja: 'この場面でナレーターが読み上げる文章です。そのまま読み上げます。',
  },
  subtitle: {
    en: 'The text shown on screen during this scene when subtitles are on.',
    ja: '字幕を入れる設定のとき、この場面のあいだ画面に出す文字です。',
  },
  visualDescription: {
    en: 'What is on screen in this scene and how it looks, concretely.',
    ja: 'この場面で画面に何がどんな状態で映っているかの、具体的な描写です。',
  },
  subject: {
    en: 'The main subject: appearance, clothes and features you can recognize on screen.',
    ja: '主役・被写体です。外見・服装・特徴など、映像の中で見分けられることを書きます。',
  },
  action: {
    en: 'The one main movement of the subject in this scene.',
    ja: 'この場面で被写体が行う、1つの主な動作です。',
  },
  environment: {
    en: 'Place, background, time of day, weather, objects around and lighting.',
    ja: '場所・背景・時間帯・天候・周りの物・照明です。',
  },
  camera: {
    en: 'Framing and at most one camera movement (e.g. low-angle slow dolly-in).',
    ja: '構図と、カメラの動き（1つまで。例: ローアングルからのゆっくりしたドリーイン）です。',
  },
  sceneStyle: {
    en: 'The look of this scene, following the visual style of the whole video.',
    ja: 'この場面の雰囲気・照明・色調です。動画全体の映像のスタイルにそろえます。',
  },
  videoPrompt: {
    en: 'The finished prompt (in English) passed as is to the video AI for this scene. If you edit the fields above, update this too.',
    ja: '動画を作るAIにそのまま渡す、この場面の完成したプロンプト（英語）です。上の欄を直したら、ここも合わせて直してください。',
  },
}

// 場面の役割の名前。選ぶ欄に、この並び順で出す
export const SCENE_PURPOSES: Record<ScenePurpose, Localized> = {
  hook: { en: 'Hook', ja: 'つかみ（Hook）' },
  introduction: { en: 'Introduction', ja: '導入（Introduction）' },
  development: { en: 'Development', ja: '展開（Development）' },
  climax: { en: 'Climax', ja: '山場（Climax）' },
  ending: { en: 'Ending', ja: '締め（Ending）' },
}

export const SCENE_PURPOSE_IDS = Object.keys(SCENE_PURPOSES) as ScenePurpose[]

// 秒数の欄を空にすると数値でない値が入るので、0として数える
function secondsOf(scene: Scene): number {
  return Number(scene.seconds) || 0
}

// 台本の全場面の秒数の合計
export function totalSeconds(script: Script): number {
  return script.scenes.reduce((sum, scene) => sum + secondsOf(scene), 0)
}

// 手で直した台本が、そのままAIに渡せない理由。渡せるなら null。
// 動画を作るAIに必ず要る欄（ナレーションと video_prompt）だけを確かめ、ほかの欄は空でもよい
export function scriptProblem(script: Script): Localized | null {
  if (script.title.trim() === '') return { en: 'The title is empty.', ja: 'タイトルが空です。' }
  for (const [index, character] of script.characters.entries()) {
    if (character.name.trim() === '' || character.appearance.trim() === '') {
      return { en: `Character ${index + 1} needs a name and a look.`, ja: `人物${index + 1}の名前と見た目を入れてください。` }
    }
  }
  for (const [index, scene] of script.scenes.entries()) {
    const n = index + 1
    if (secondsOf(scene) < 1) return { en: `Scene ${n} must be at least 1 second long.`, ja: `場面${n}の長さは1秒以上にしてください。` }
    if (scene.narration.trim() === '') return { en: `The narration of scene ${n} is empty.`, ja: `場面${n}のナレーションが空です。` }
    if (scene.video_prompt.trim() === '') return { en: `The video prompt of scene ${n} is empty.`, ja: `場面${n}の Video Prompt が空です。` }
  }
  return null
}

// 手で足す、中身が空の場面
export function emptyScene(): Scene {
  return {
    seconds: 3,
    scene_purpose: 'development',
    narration: '',
    subtitle: '',
    visual_description: '',
    subject: '',
    action: '',
    environment: '',
    camera: '',
    visual_style: '',
    video_prompt: '',
  }
}

// 手で足す、中身が空の人物
export function emptyCharacter(): Character {
  return { name: '', appearance: '' }
}
