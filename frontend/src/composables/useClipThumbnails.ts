import { onBeforeUnmount, type Ref, shallowRef, watch } from 'vue'
import type { VideoClip } from '../modules/movie.ts'

// 同時にコマを取る数（＝画面の外に作る video の数）。プレビューの再生の邪魔をしないよう、少なくする
const MAX_WORKERS = 2
// 取ったコマの高さ（px）。Timeline のクリップの高さの約2倍（高精細の画面でもぼやけない大きさ）
const PICTURE_HEIGHT = 112
// 取ったコマを持っておく数。使っていないものを、古いほうから捨てる
const MAX_PICTURES = 120
// 1つのコマを取るのに、これより長くかかったらあきらめる（ミリ秒）
const CAPTURE_TIMEOUT_MS = 10_000
// シークが終わってから、そのコマが画面に出せるようになるのを待つ長さの上限（ミリ秒）
const FRAME_WAIT_MS = 100

// 取るコマ。id はもとの URL と秒で決まり、同じコマを使うクリップで使い回す
type Target = { clipKey: string; id: string; url: string; seconds: number }

// 動画のクリップの背景に出す、使い始めの位置（clip.start）のコマを用意する。
// 返す thumbnails は、クリップの key ごとの絵の URL（まだ取れていない・取れなかったクリップは入らない）。
// hold が true の間（左端をドラッグしている間）は取り直さず、前の絵のままにする
export function useClipThumbnails(clips: () => VideoClip[], hold: Ref<boolean>) {
  const thumbnails = shallowRef<ReadonlyMap<string, string>>(new Map())
  // 取ったコマ（id ごとの blob の URL）。取れなかったものは null にして、何度も取り直さない。使った順に並べる
  const pictures = new Map<string, string | null>()
  // 今のクリップに要るコマ
  let targets: Target[] = []
  // 取っている途中のコマ。中断するときに abort する
  const running = new Map<string, AbortController>()
  let workers = 0

  function update() {
    targets = clips()
      .filter((clip) => clip.source.sourceSeconds !== null)
      .map((clip) => ({ clipKey: clip.key, id: `${clip.source.url}#${clip.start}`, url: clip.source.url, seconds: clip.start }))
    // 途中で要らなくなったものはやめて、要るものに順番を回す
    const wanted = new Set(targets.map((target) => target.id))
    for (const [id, controller] of running) {
      if (!wanted.has(id)) controller.abort()
    }
    refresh()
    while (workers < MAX_WORKERS && nextTarget('')) void work()
  }

  // 取れたコマをクリップに割り当てる。取っている途中のクリップは、前の絵を残す（ちらつかないように）
  function refresh() {
    const next = new Map<string, string>()
    for (const { clipKey, id } of targets) {
      const picture = pictures.get(id)
      const url = picture === undefined ? thumbnails.value.get(clipKey) : picture
      if (url) next.set(clipKey, url)
      if (picture !== undefined) {
        pictures.delete(id)
        pictures.set(id, picture)
      }
    }
    thumbnails.value = next
    discardOld(new Set(next.values()))
  }

  // 持つ数を超えた分を、使っていない古いものから捨てる
  function discardOld(shown: Set<string>) {
    const wanted = new Set(targets.map((target) => target.id))
    for (const [id, picture] of pictures) {
      if (pictures.size <= MAX_PICTURES) return
      if (wanted.has(id) || (picture && shown.has(picture))) continue
      if (picture) URL.revokeObjectURL(picture)
      pictures.delete(id)
    }
  }

  // 次に取るコマ。読み込んである動画（loadedUrl）のものがあれば、読み込み直さずに済むよう先にする
  function nextTarget(loadedUrl: string): Target | undefined {
    const waiting = targets.filter((target) => !pictures.has(target.id) && !running.has(target.id))
    return waiting.find((target) => target.url === loadedUrl) ?? waiting[0]
  }

  // 取るコマが無くなるまで、1つの video で順に取る
  async function work() {
    workers += 1
    let video: HTMLVideoElement | null = null
    let loadedUrl = ''
    for (let target = nextTarget(loadedUrl); target; target = nextTarget(loadedUrl)) {
      const { id, url, seconds } = target
      const controller = new AbortController()
      let timedOut = false
      const timer = window.setTimeout(() => {
        timedOut = true
        controller.abort()
      }, CAPTURE_TIMEOUT_MS)
      running.set(id, controller)
      try {
        if (!video || loadedUrl !== url) {
          if (video) release(video)
          video = createVideo()
          loadedUrl = url
          await load(video, url, controller.signal)
        }
        pictures.set(id, await capture(video, seconds, controller.signal))
      } catch {
        // 取れなければ絵を出さないだけにする。要らなくなってやめたものは、また要るときに取れるよう記録しない
        if (timedOut || !controller.signal.aborted) pictures.set(id, null)
        // 途中のシークの知らせが次のコマに混ざらないよう、video ごと作り直す
        if (video) release(video)
        video = null
        loadedUrl = ''
      } finally {
        window.clearTimeout(timer)
        running.delete(id)
      }
      refresh()
    }
    if (video) release(video)
    workers -= 1
  }

  // 取るコマが変わったときだけ動かす（映す位置や長さだけの変更では何もしない）
  watch(
    [() => clips().map((clip) => `${clip.key} ${clip.source.url} ${clip.start}`).join('\n'), hold],
    () => {
      if (!hold.value) update()
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    targets = []
    for (const controller of running.values()) controller.abort()
    for (const picture of pictures.values()) {
      if (picture) URL.revokeObjectURL(picture)
    }
    pictures.clear()
    thumbnails.value = new Map()
  })

  return { thumbnails }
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
