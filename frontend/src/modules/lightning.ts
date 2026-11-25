// 背景に落ちる稲妻の形を作る。描くのは composables/useLightning.ts

export type Point = { x: number; y: number }

// 1本の線。幹は太く、枝は細く薄くする
export type BoltStroke = { points: Point[]; width: number; alpha: number }

// 0 以上 1 未満の乱数を返す関数（テストで差し替えられるよう受け取る）
export type Random = () => number

function between(random: Random, min: number, max: number): number {
  return min + random() * (max - min)
}

// start からジグザグに下へ伸ばし、bottom に届くか、steps 回で止める
function walk(random: Random, start: Point, bottom: number, sway: number, maxSteps: number): Point[] {
  const points = [start]
  let { x, y } = start
  for (let i = 0; i < maxSteps && y < bottom; i++) {
    y += between(random, 8, 28)
    x += between(random, -sway, sway)
    points.push({ x, y })
  }
  return points
}

// 画面の上端から落ちる稲妻を1つ作る。幹のところどころから枝分かれさせる
export function createBolt(width: number, height: number, random: Random = Math.random): BoltStroke[] {
  const start = { x: between(random, width * 0.05, width * 0.95), y: -10 }
  const bottom = height * between(random, 0.55, 1.05)
  const trunk = walk(random, start, bottom, 22, 200)
  const strokes: BoltStroke[] = [{ points: trunk, width: 2.2, alpha: 1 }]
  for (const point of trunk.slice(2, -2)) {
    if (random() > 0.12) continue
    const branch = walk(random, point, bottom, 30, Math.round(between(random, 4, 12)))
    strokes.push({ points: branch, width: 1, alpha: 0.55 })
  }
  return strokes
}

// 落ちてからの経過（0〜1）に対する明るさ。一度光って暗くなり、もう一度瞬いてから消える
export function boltBrightness(progress: number): number {
  if (progress < 0 || progress >= 1) return 0
  if (progress < 0.1) return 1
  if (progress < 0.2) return 0.25
  if (progress < 0.3) return 0.9
  return 0.9 * (1 - (progress - 0.3) / 0.7)
}
