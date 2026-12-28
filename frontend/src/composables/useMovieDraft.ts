import { shallowRef, watch } from 'vue'
import { type MovieEdit, parseMovieEdit, serializeMovieEdit } from '../modules/movieEdit.ts'

const STORAGE_KEY = 'movie-editor-draft'
// 変わってから保存するまで待つ時間（ミリ秒）。ドラッグや文字の入力の途中で、何度も書かないように
const SAVE_DELAY_MS = 500

// いまブラウザーに保存してある内容（見せるだけのもの。ホームの「編集の続き」に使う）。保存するたびに入れ替える
export const savedMovieEdit = shallowRef<MovieEdit | null>(loadMovieDraft())

// ブラウザーに保存してある編集の状態。無い・読めないなら null
export function loadMovieDraft(): MovieEdit | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY)
    return text === null ? null : parseMovieEdit(text)
  } catch {
    return null
  }
}

// read の返す編集の状態が変わるたびに、少し待ってからブラウザーに保存する
export function autosaveMovieDraft(read: () => MovieEdit) {
  let timer: ReturnType<typeof setTimeout> | undefined

  function save() {
    clearTimeout(timer)
    timer = undefined
    try {
      const edit = read()
      localStorage.setItem(STORAGE_KEY, serializeMovieEdit(edit))
      savedMovieEdit.value = edit
    } catch {
      // 保存できない設定のブラウザーでも、編集は続けられるようにする
    }
  }

  watch(read, () => {
    clearTimeout(timer)
    timer = setTimeout(save, SAVE_DELAY_MS)
  })
  // 変えてすぐに閉じても残るよう、待っている途中なら今すぐ保存する
  window.addEventListener('pagehide', () => {
    if (timer !== undefined) save()
  })
}
