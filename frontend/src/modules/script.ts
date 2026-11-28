import type { Scene, Script } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 台本の各欄の説明。画面の欄の下に出す
export const FIELD_HELP: Record<'title' | 'seconds' | 'narration' | 'visual', Localized> = {
  title: {
    en: 'The title of the video. It is given to the video AI as a hint about the content (it does not appear on screen).',
    ja: '動画の題名です。内容の手がかりとして動画を作るAIに渡します（画面には映りません）。',
  },
  seconds: {
    en: 'How many seconds this scene lasts. The scenes add up to the length of the video.',
    ja: 'この場面が続く秒数です。全場面の合計が動画の長さになります。',
  },
  narration: {
    en: 'What the narrator reads in this scene. With subtitles on, it also appears on screen as written.',
    ja: 'この場面でナレーターが読み上げる文章です。字幕を入れる設定なら、そのまま画面にも出ます。',
  },
  visual: {
    en: 'A description of what this scene shows. The video AI creates the footage from this text.',
    ja: 'この場面で映すものの説明です。動画を作るAIは、この文章から映像を作ります。',
  },
}

// 秒数の欄を空にすると数値でない値が入るので、0として数える
function secondsOf(scene: Scene): number {
  return Number(scene.seconds) || 0
}

// 台本の全場面の秒数の合計
export function totalSeconds(script: Script): number {
  return script.scenes.reduce((sum, scene) => sum + secondsOf(scene), 0)
}

// 手で直した台本が、そのままAIに渡せない理由。渡せるなら null
export function scriptProblem(script: Script): Localized | null {
  if (script.title.trim() === '') return { en: 'The title is empty.', ja: 'タイトルが空です。' }
  for (const [index, scene] of script.scenes.entries()) {
    const n = index + 1
    if (secondsOf(scene) < 1) return { en: `Scene ${n} must be at least 1 second long.`, ja: `場面${n}の長さは1秒以上にしてください。` }
    if (scene.narration.trim() === '') return { en: `The narration of scene ${n} is empty.`, ja: `場面${n}のナレーションが空です。` }
    if (scene.visual.trim() === '') return { en: `The visual of scene ${n} is empty.`, ja: `場面${n}の映像が空です。` }
  }
  return null
}

// 手で足す、中身が空の場面
export function emptyScene(): Scene {
  return { narration: '', visual: '', seconds: 3 }
}
