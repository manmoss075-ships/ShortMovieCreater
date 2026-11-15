import type { Scene, Script } from '../types/api.ts'

// 台本の各欄の説明。画面の欄の下に出す
export const FIELD_HELP = {
  title: '動画の題名です。内容の手がかりとして動画を作るAIに渡します（画面には映りません）。',
  seconds: 'この場面が続く秒数です。全場面の合計が動画の長さになります。',
  narration: 'この場面でナレーターが読み上げる文章です。字幕を入れる設定なら、そのまま画面にも出ます。',
  visual: 'この場面で映すものの説明です。動画を作るAIは、この文章から映像を作ります。',
}

// 秒数の欄を空にすると数値でない値が入るので、0として数える
function secondsOf(scene: Scene): number {
  return Number(scene.seconds) || 0
}

// 台本の全場面の秒数の合計
export function totalSeconds(script: Script): number {
  return script.scenes.reduce((sum, scene) => sum + secondsOf(scene), 0)
}

// 手で直した台本が、そのままAIに渡せない理由。渡せるなら空文字
export function scriptProblem(script: Script): string {
  if (script.title.trim() === '') return 'タイトルが空です。'
  for (const [index, scene] of script.scenes.entries()) {
    const name = `場面${index + 1}`
    if (secondsOf(scene) < 1) return `${name}の長さは1秒以上にしてください。`
    if (scene.narration.trim() === '') return `${name}のナレーションが空です。`
    if (scene.visual.trim() === '') return `${name}の映像が空です。`
  }
  return ''
}

// 手で足す、中身が空の場面
export function emptyScene(): Scene {
  return { narration: '', visual: '', seconds: 3 }
}
