import { computed } from 'vue'
import { type CaptionPosition, fixedKey, type SubtitleClip } from '../modules/movie.ts'
import { clampSize, lookOf, type StageText, stepSize } from '../modules/textLook.ts'
import type { TextStyle } from '../types/api.ts'
import { useLayoutInfo } from './useLayoutInfo.ts'
import { useMovieEditor } from './useMovieEditor.ts'

type TextChanges = { text?: string; position?: CaptionPosition | null; style?: TextStyle | null }

// 選んでいる文字（字幕か、ずっと出す文字）。プレビューの小さな道具と、右の欄で、同じように直せるようにする
export function useSelectedText() {
  const { subtitleTracks, orientation, selectedSubtitle, selectedFixed, updateSubtitle, updateFixedText, rememberLook } = useMovieEditor()
  const { info } = useLayoutInfo()

  const text = computed<StageText | null>(() => {
    const subtitle = selectedSubtitle.value
    const track = subtitleTracks.value.find((item) => item.id === subtitle?.track)
    if (subtitle && track) return { kind: 'subtitle', key: subtitle.key, subtitle, track }
    const fixed = selectedFixed.value
    return fixed && { kind: fixed.role, key: fixedKey(fixed.role), fixed }
  })
  // 今の見た目。ずっと出す文字の決まった見た目を読めるまでは null
  const style = computed(() => (text.value && info.value ? lookOf(text.value, orientation.value, info.value.styles) : null))

  // 文字・場所・見た目（字幕なら、出す時間と段も）を変える
  function change(changes: TextChanges & Partial<Pick<SubtitleClip, 'at' | 'seconds' | 'track'>>) {
    const current = text.value
    if (current?.kind === 'subtitle') updateSubtitle(current.key, { ...current.subtitle, ...changes })
    else if (current) updateFixedText({ ...current.fixed, ...(changes satisfies TextChanges) })
  }

  function setStyle(next: TextStyle | null) {
    if (!text.value) return
    change({ style: next })
    rememberLook(text.value.kind, next)
  }

  function setSize(size: number) {
    if (text.value && style.value && Number.isFinite(size)) setStyle({ ...style.value, size: clampSize(text.value.kind, size) })
  }

  // 少し大きく（direction が 1）・小さく（-1）する
  function step(direction: 1 | -1) {
    if (text.value && style.value) setSize(stepSize(text.value.kind, style.value.size, direction))
  }

  return { text, style, change, setStyle, setSize, step }
}
