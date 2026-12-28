import { computed, ref, watch } from 'vue'

// 書きかけをブラウザーに残す仕組み。Shorts・Scenario・Narration・Beat Editor と、作品の保存できていない変更で使う。
// 保存できない設定のブラウザーや、いっぱいのときも、残らないだけで画面は使えるようにする

// 変わってから保存するまで待つ時間（ミリ秒）。ドラッグや文字の入力の途中で、何度も書かないように
const SAVE_DELAY_MS = 500

// 残す場所の名前と、残す文字列との変換。parse は、読めなければ null を返す
export type DraftFormat<T> = {
  key: string
  parse: (text: string) => T | null
  serialize: (value: T) => string
}

// ブラウザーに残してある書きかけ。無い・読めないなら null
export function loadDraft<T>(format: DraftFormat<T>): T | null {
  try {
    const text = localStorage.getItem(format.key)
    return text === null ? null : format.parse(text)
  } catch {
    return null
  }
}

// 今すぐブラウザーに残し、残した文字列を返す。残せなければ null
export function storeDraft<T>(format: DraftFormat<T>, value: T): string | null {
  try {
    const text = format.serialize(value)
    localStorage.setItem(format.key, text)
    return text
  } catch {
    return null
  }
}

// ブラウザーに残してあるものを消す。text と違うもの（ほかのタブがあとから残したもの）なら、消さない
export function dropDraft(key: string, text: string) {
  try {
    if (localStorage.getItem(key) === text) localStorage.removeItem(key)
  } catch {
    // 読めないブラウザーには、残してもいない
  }
}

function isStored(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null
  } catch {
    return false
  }
}

// read の返す中身が変わるたびに、少し待ってからブラウザーに残す。
// read が null を返すとき（残すものが無い）と、中身が setPlain() で決めたもののときは、残してあるものを消す
function autosaveDraft<T>(format: DraftFormat<T>, read: () => T | null) {
  let timer: ReturnType<typeof setTimeout> | undefined
  // 残さなくてよい中身（最初の状態や、保存・依頼の済んだもの）。決めていなければ null
  let plain: string | null = null
  // 消してよいものが残してあるか。ほかのタブがあとから残したものを、このタブが何も変えずに消さないように見る
  let stored = isStored(format.key)

  // 今の中身を、残す文字列にしたもの。文字列にするときに奥まで読むので、入力の欄を1つ変えただけでも変わる
  const text = computed(() => {
    const value = read()
    return value === null ? null : format.serialize(value)
  })

  function hasContent(): boolean {
    return text.value !== null && text.value !== plain
  }

  function save() {
    clearTimeout(timer)
    timer = undefined
    try {
      const next = text.value
      if (next === null || next === plain) {
        if (stored) localStorage.removeItem(format.key)
        stored = false
        return
      }
      localStorage.setItem(format.key, next)
      stored = true
    } catch {
      // 残せなくても、編集は続けられるようにする
    }
  }

  watch(text, () => {
    clearTimeout(timer)
    timer = setTimeout(save, SAVE_DELAY_MS)
  })
  // 変えてすぐに閉じても残るよう、待っている途中なら今すぐ保存する
  window.addEventListener('pagehide', () => {
    if (timer !== undefined) save()
  })

  function setPlain(value: string | null) {
    plain = value
  }

  return { text, hasContent, save, setPlain }
}

// 入力の画面の書きかけを残し、開いたときに戻す。画面が最初の状態のときに呼ぶ（そのときの中身は、書きかけとして残さない）。
// write は、残してあった書きかけを画面に戻す
export function keepDraft<T>(format: DraftFormat<T>, read: () => T | null, write: (value: T) => void) {
  const first = read()
  const initial = first === null ? null : format.serialize(first)
  const loaded = loadDraft(format)
  if (loaded !== null) write(loaded)

  const draft = autosaveDraft(format, read)
  draft.setPlain(initial)
  // 「前回の続きです」を出すか。最初からにした・保存や依頼が済んだ・別のものを開いたら消す
  const resumed = ref(draft.hasContent())
  const resumedText = draft.text.value
  watch(draft.text, () => {
    if (!draft.hasContent()) resumed.value = false
  })

  // 今の中身は済んだ（保存した・依頼した・最初に戻した）ものとして、残してあるものを消す。
  // 画面に入力が残っていても、次に変えるまでは残さない
  function finish() {
    draft.setPlain(draft.text.value)
    draft.save()
    resumed.value = false
  }

  return {
    // 今の中身。保存や依頼の前と後で比べて、待っている間に変えていないかを見る
    text: draft.text,
    hasContent: draft.hasContent,
    resumed,
    // 続きを始めてから、何か変えたか
    edited: () => draft.text.value !== resumedText,
    finish,
  }
}

// url のもの（保存した台本など）が、もう無いか。バックエンドに届かないなど、分からなければ false
export async function isGone(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).status === 404
  } catch {
    return false
  }
}
