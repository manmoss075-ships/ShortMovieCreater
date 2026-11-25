import { onBeforeUnmount, onMounted, type Ref } from 'vue'
import { boltBrightness, createBolt, type BoltStroke } from '../modules/lightning.ts'

// 1回の稲妻が光ってから消えるまで（ミリ秒）
const BOLT_DURATION = 650
// 次の稲妻までの間（ミリ秒）
const MIN_INTERVAL = 2500
const MAX_INTERVAL = 7000

type Strike = { strokes: BoltStroke[]; startedAt: number }

// 背景の canvas に、ときどき稲妻を落とす。
// 中身の操作の邪魔をしないよう、canvas は画面の奥に置いて触れなくしておく（CSS の .lightning）。
// 動きを減らす設定の人には落とさない
export function useLightning(canvas: Ref<HTMLCanvasElement | null>) {
  let strikes: Strike[] = []
  let frame = 0
  let timer = 0

  function resize() {
    const el = canvas.value
    if (!el) return
    const ratio = window.devicePixelRatio || 1
    el.width = Math.round(window.innerWidth * ratio)
    el.height = Math.round(window.innerHeight * ratio)
    el.getContext('2d')?.setTransform(ratio, 0, 0, ratio, 0, 0)
  }

  function scheduleStrike() {
    timer = window.setTimeout(
      () => {
        // 裏のタブでは落とさない（戻ったときに溜まった稲妻が一度に出ないように）
        if (!document.hidden) {
          strikes.push({ strokes: createBolt(window.innerWidth, window.innerHeight), startedAt: performance.now() })
          if (!frame) frame = requestAnimationFrame(draw)
        }
        scheduleStrike()
      },
      MIN_INTERVAL + Math.random() * (MAX_INTERVAL - MIN_INTERVAL),
    )
  }

  function draw(now: number) {
    const el = canvas.value
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
    strikes = strikes.filter((strike) => now - strike.startedAt < BOLT_DURATION)

    for (const strike of strikes) {
      const brightness = boltBrightness((now - strike.startedAt) / BOLT_DURATION)
      // 光った瞬間だけ、画面全体をうっすら明るくする
      ctx.fillStyle = `rgb(255 212 0 / ${brightness * 0.05})`
      ctx.fillRect(0, 0, window.innerWidth, window.innerHeight)
      for (const stroke of strike.strokes) {
        ctx.beginPath()
        stroke.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
        ctx.lineJoin = 'miter'
        ctx.lineWidth = stroke.width
        ctx.strokeStyle = `rgb(255 243 160 / ${brightness * stroke.alpha})`
        ctx.shadowColor = '#ffd400'
        ctx.shadowBlur = 18
        ctx.stroke()
      }
    }
    ctx.shadowBlur = 0

    frame = strikes.length > 0 ? requestAnimationFrame(draw) : 0
  }

  onMounted(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    resize()
    window.addEventListener('resize', resize)
    scheduleStrike()
  })

  onBeforeUnmount(() => {
    window.clearTimeout(timer)
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', resize)
  })
}
