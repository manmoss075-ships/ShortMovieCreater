import type { Video } from '../types/api.ts'
import { useMovieEditor } from './useMovieEditor.ts'
import { useNavigation } from './useNavigation.ts'
import { useVideoLibrary } from './useVideoLibrary.ts'

const { remove } = useVideoLibrary()
const { videoClips, checkAgain, checkSources } = useMovieEditor()
const { tab } = useNavigation()

// 作った動画を削除する。開いている作品で使っていれば、そのクリップも外す
export async function removeVideo(video: Video) {
  const { url } = video
  const used = videoClips.value.some((clip) => clip.source.url === url)
  await remove(video, {
    note: used ? { en: 'Its clips in the open project will be removed too', ja: '開いている作品で使っているクリップも外れます' } : undefined,
    // すぐ元に戻したときにクリップが残っているよう、戻せる間は外さず、知らせが消えてから確かめる
    onGone: () => {
      checkAgain(url)
      if (tab.value === 'project') void checkSources()
    },
  })
}
