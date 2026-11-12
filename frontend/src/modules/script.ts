import type { Script } from '../types/api.ts'

// 台本の全場面の秒数の合計
export function totalSeconds(script: Script): number {
  return script.scenes.reduce((sum, scene) => sum + scene.seconds, 0)
}
