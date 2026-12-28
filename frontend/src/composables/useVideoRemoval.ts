import type { Video } from '../types/api.ts'
import { useMovieEditor } from './useMovieEditor.ts'
import { useVideoLibrary } from './useVideoLibrary.ts'

const { remove } = useVideoLibrary()
const { videoClips } = useMovieEditor()

// 作った動画を削除する。開いている作品で使っていれば、書き出せなくなることを伝える（クリップは残る）
export async function removeVideo(video: Video) {
  const { url } = video
  const used = videoClips.value.some((clip) => clip.source.url === url)
  await remove(video, {
    note: used ? { en: 'It is used in the open project, which cannot be exported without it', ja: '開いている作品で使っているので、このままでは書き出せません' } : undefined,
  })
}
