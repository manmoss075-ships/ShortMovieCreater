// Movie の編集の状態。元に戻す・やり直すで控えておき、戻すもの。Vue も fetch も使わない

import type { AudioClip, MovieOrientation, SubtitleClip, VideoClip } from './movie.ts'

// 選択・再生位置・倍率などの、画面の見え方だけのものは含めない。
// 項目を足すときは、ここと、useMovieEditor の readEdit()・writeEdit() に足す
export type MovieEdit = {
  title: string
  orientation: MovieOrientation
  originalVolume: number
  videoClips: VideoClip[]
  audioClips: AudioClip[]
  subtitles: SubtitleClip[]
}

// 中身が同じか。クリップの並びは変えるたびに作り直すので、同じ参照なら中身は比べない
export function sameMovieEdit(a: MovieEdit, b: MovieEdit): boolean {
  return (Object.keys(a) as (keyof MovieEdit)[]).every((key) => a[key] === b[key] || JSON.stringify(a[key]) === JSON.stringify(b[key]))
}
