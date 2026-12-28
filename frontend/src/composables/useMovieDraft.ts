import { shallowRef } from 'vue'
import { type MovieEdit, parseMovieEdit, serializeMovieEdit } from '../modules/movieEdit.ts'
import { autosaveDraft, type DraftFormat, loadDraft } from './useDraft.ts'

const MOVIE_DRAFT: DraftFormat<MovieEdit> = { key: 'movie-editor-draft', parse: parseMovieEdit, serialize: serializeMovieEdit }

// いまブラウザーに保存してある内容（見せるだけのもの。ホームの「編集の続き」に使う）。保存するたびに入れ替える
export const savedMovieEdit = shallowRef<MovieEdit | null>(loadMovieDraft())

// ブラウザーに保存してある編集の状態。無い・読めないなら null
export function loadMovieDraft(): MovieEdit | null {
  return loadDraft(MOVIE_DRAFT)
}

// read の返す編集の状態が変わるたびに、少し待ってからブラウザーに保存する
export function autosaveMovieDraft(read: () => MovieEdit) {
  autosaveDraft(MOVIE_DRAFT, read, (edit) => {
    savedMovieEdit.value = edit
  })
}
