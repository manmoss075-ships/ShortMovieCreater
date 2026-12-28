import { computed, onBeforeUnmount, ref, shallowReactive, watch } from 'vue'

// 動画のコマを、画面の外の video と canvas で小さく取って使い回す。
// 取る仕組みと取ったコマは、どの画面・部品から使っても1つだけにする（画面の外の video を増やさないため）

// 同時にコマを取る数（＝画面の外に作る video の数）。プレビューの再生の邪魔をしないよう、少なくする
const MAX_WORKERS = 2
// 再生やドラッグをしている間に、同時に取る数と、1つ取るごとに空ける間（ミリ秒）
const RESTING_WORKERS = 1
const REST_MS = 200
// 取ったコマの高さ（px）。並べる高さ（Timeline のクリップは約56px、「使うところを選ぶ」は96px）より大きくする
const PICTURE_HEIGHT = 160
// 取ったコマを持っておく数。使っていないものを、古いほうから捨てる
const MAX_PICTURES = 400
// 1つのコマを取るのに、これより長くかかったらあきらめる（ミリ秒）
const CAPTURE_TIMEOUT_MS = 10_000
// シークが終わってから、そのコマが画面に出せるようになるのを待つ長さの上限（ミリ秒）
const FRAME_WAIT_MS = 100

// 要るコマ。rank の小さいものから先に取る
export type WantedFrame = { url: string; seconds: number; rank: number }

// 取ったコマ（もとの URL と秒ごとの blob の URL）。取れなかったものは null にして、何度も取り直さない
const pictures = shallowReactive(new Map<string, string | null>())
// 動画の縦横比（幅÷高さ）。1つでもコマを取り始めた動画だけに入る
const ratios = shallowReactive(new Map<string, number>())
// pictures の id を、使った順に並べたもの
const usedOrder = new Set<string>()
// 使っている部品ごとの、今要るコマ
const consumers = new Set<{ frames: WantedFrame[] }>()
// 取っている途中のコマ。中断するときに abort する
const running = new Map<string, { url: string; controller: AbortController }>()
// 再生やドラッグをしていて、取るのを控えてほしい部品
const resting = new Set<symbol>()
let workers = 0
let scheduled = false

function frameId(url: string, seconds: number): string {
  return `${url}#${seconds}`
}

// 取ったコマの blob の URL。まだなら undefined、取れなかったら null
export function pictureOf(url: string, seconds: number): string | null | undefined {
  return pictures.get(frameId(url, seconds))
}

// 動画の縦横比（幅÷高さ。回転の情報を当てたあと）。まだ分からなければ undefined
export function ratioOf(url: string): number | undefined {
  return ratios.get(url)
}

// wanted の返すコマを取るようにする。部品が無くなったら、取るのをやめる
export function useWantedFrames(wanted: () => WantedFrame[]) {
  const consumer = { frames: [] as WantedFrame[] }
  consumers.add(consumer)
  watch(
    wanted,
    (frames) => {
      consumer.frames = frames
      schedule()
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    consumers.delete(consumer)
    schedule()
  })
}

// 止まった絵を1つ使う。取り直している間は、前の絵のままにする。
// rank が null なら取らない。hold が true の間（位置をドラッグしている間）も取り直さない
export function useStillFrame(still: () => { url: string; seconds: number; rank: number | null; hold: boolean }) {
  // 取りたい位置と、いま見せている位置
  const target = ref(still().seconds)
  const shown = ref(target.value)

  watch([() => still().seconds, () => still().hold], ([seconds, hold]) => {
    if (!hold) target.value = seconds
  })
  useWantedFrames(() => {
    const { url, rank } = still()
    if (rank === null) return []
    // 見せている絵も、使っている間は捨てないようにする
    return [...new Set([target.value, shown.value])].map((seconds) => ({ url, seconds, rank }))
  })
  watch(
    () => pictureOf(still().url, target.value),
    (picture) => {
      if (picture !== undefined) shown.value = target.value
    },
    { immediate: true },
  )

  return computed(() => pictureOf(still().url, shown.value) ?? null)
}

// busy が true の間（再生・ドラッグをしている間）は、その邪魔をしないよう、コマをゆっくり取る
export function useFrameRest(busy: () => boolean) {
  const id = Symbol('rest')
  const end = () => {
    if (resting.delete(id)) schedule()
  }
  watch(
    busy,
    (now) => {
      if (now) resting.add(id)
      else end()
    },
    { immediate: true },
  )
  onBeforeUnmount(end)
}

// 取れなかったことの記録を消して、また取れるようにする（無くなっていたファイルが戻ったとき）
export function forgetFailedFrames(url: string) {
  for (const [id, picture] of pictures) {
    if (picture !== null || !id.startsWith(`${url}#`)) continue
    pictures.delete(id)
    usedOrder.delete(id)
  }
  schedule()
}

// たくさんの部品が一度に変わっても、見直すのは1回にする
function schedule() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    update()
  })
}

// 今要るコマ。同じコマは、いちばん先に要る順番にまとめる
function wantedFrames(): Map<string, WantedFrame> {
  const wanted = new Map<string, WantedFrame>()
  for (const { frames } of consumers) {
    for (const frame of frames) {
      const id = frameId(frame.url, frame.seconds)
      const known = wanted.get(id)
      if (!known || frame.rank < known.rank) wanted.set(id, frame)
    }
  }
  return wanted
}

function update() {
  const wanted = wantedFrames()
  const urls = new Set([...wanted.values()].map((frame) => frame.url))
  // 使わなくなった動画のものはやめて、要るものに順番を回す。
  // まだ使う動画のものは、やめて読み込み直すより早いので、最後まで取る
  for (const { url, controller } of running.values()) {
    if (!urls.has(url)) controller.abort()
  }
  for (const id of wanted.keys()) {
    if (!usedOrder.delete(id)) continue
    usedOrder.add(id)
  }
  discardOld(wanted)
  const waiting = [...wanted.keys()].filter((id) => !pictures.has(id) && !running.has(id)).length
  for (let free = Math.min(waiting, workerLimit() - workers); free > 0; free -= 1) void work()
}

function workerLimit(): number {
  return resting.size > 0 ? RESTING_WORKERS : MAX_WORKERS
}

// 持つ数を超えた分を、使っていない古いものから捨てる
function discardOld(wanted: Map<string, WantedFrame>) {
  for (const id of usedOrder) {
    if (pictures.size <= MAX_PICTURES) return
    if (wanted.has(id)) continue
    const picture = pictures.get(id)
    if (picture) URL.revokeObjectURL(picture)
    pictures.delete(id)
    usedOrder.delete(id)
  }
}

function keep(id: string, picture: string | null) {
  pictures.set(id, picture)
  usedOrder.add(id)
  discardOld(wantedFrames())
}

// 次に取るコマ。同じ順番の中では、読み込んである動画（loadedUrl）のものを、読み込み直さずに済むよう先にする
function nextFrame(loadedUrl: string): WantedFrame | undefined {
  let best: WantedFrame | undefined
  for (const [id, frame] of wantedFrames()) {
    if (pictures.has(id) || running.has(id)) continue
    if (!best || frame.rank < best.rank || (frame.rank === best.rank && frame.url === loadedUrl && best.url !== loadedUrl)) best = frame
  }
  return best
}

// 取るコマが無くなるまで、1つの video で順に取る
async function work() {
  workers += 1
  let video: HTMLVideoElement | null = null
  let loadedUrl = ''
  while (workers <= workerLimit()) {
    const frame = nextFrame(loadedUrl)
    if (!frame) break
    const { url, seconds } = frame
    const id = frameId(url, seconds)
    const controller = new AbortController()
    let timedOut = false
    const timer = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, CAPTURE_TIMEOUT_MS)
    running.set(id, { url, controller })
    try {
      if (!video || loadedUrl !== url) {
        if (video) release(video)
        video = createVideo()
        loadedUrl = url
        await load(video, url, controller.signal)
        if (video.videoWidth > 0 && video.videoHeight > 0) ratios.set(url, video.videoWidth / video.videoHeight)
      }
      keep(id, await capture(video, seconds, controller.signal))
    } catch {
      // 取れなければ絵を出さないだけにする。要らなくなってやめたものは、また要るときに取れるよう記録しない
      if (timedOut || !controller.signal.aborted) keep(id, null)
      // 途中のシークの知らせが次のコマに混ざらないよう、video ごと作り直す
      if (video) release(video)
      video = null
      loadedUrl = ''
    } finally {
      window.clearTimeout(timer)
      running.delete(id)
    }
    if (resting.size > 0) await new Promise((resolve) => window.setTimeout(resolve, REST_MS))
  }
  if (video) release(video)
  workers -= 1
}

function createVideo(): HTMLVideoElement {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  return video
}

// 読み込みを止めて、接続とデコーダーを手放す
function release(video: HTMLVideoElement) {
  video.removeAttribute('src')
  video.load()
}

// name の知らせを待つ。読み込みに失敗したか、signal で中断したら例外にする
function waitFor(video: HTMLVideoElement, name: 'loadeddata' | 'seeked' | 'canplay', signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (settle: () => void) => {
      video.removeEventListener(name, onReady)
      video.removeEventListener('error', onFail)
      signal.removeEventListener('abort', onFail)
      settle()
    }
    const onReady = () => finish(resolve)
    const onFail = () => finish(() => reject(new Error('コマを取れませんでした')))
    video.addEventListener(name, onReady)
    video.addEventListener('error', onFail)
    signal.addEventListener('abort', onFail)
    if (signal.aborted) onFail()
  })
}

async function load(video: HTMLVideoElement, url: string, signal: AbortSignal) {
  const loaded = waitFor(video, 'loadeddata', signal)
  video.src = url
  await loaded
}

// シークの知らせのあとも、描けるのが1つ前のコマのままのブラウザーがあるので、新しいコマが出るのを少し待つ。
// もう出ていれば知らせは来ないので、待つ長さに上限を付ける
function waitForFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, FRAME_WAIT_MS)
    video.requestVideoFrameCallback?.(() => resolve())
  })
}

// seconds 秒目のコマを小さく縮めて、blob の URL で返す
async function capture(video: HTMLVideoElement, seconds: number, signal: AbortSignal): Promise<string> {
  const seeked = waitFor(video, 'seeked', signal)
  video.currentTime = seconds
  await seeked
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await waitFor(video, 'canplay', signal)
  await waitForFrame(video)

  // videoWidth・videoHeight は、回転の情報を当てたあとの大きさ
  const { videoWidth, videoHeight } = video
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, PICTURE_HEIGHT / videoHeight)
  canvas.width = Math.max(1, Math.round(videoWidth * scale))
  canvas.height = Math.max(1, Math.round(videoHeight * scale))
  const context = canvas.getContext('2d')
  if (!context || videoWidth === 0 || videoHeight === 0) throw new Error('コマを描けませんでした')
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
  if (!blob || signal.aborted) throw new Error('コマを画像にできませんでした')
  return URL.createObjectURL(blob)
}
