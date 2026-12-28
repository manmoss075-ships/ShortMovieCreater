import { isRecord, parseTextStyle } from '../modules/savedDraft.ts'
import type { MovieOrientation } from '../modules/movie.ts'
import type { TextKind } from '../modules/textLook.ts'
import type { TextStyle } from '../types/api.ts'

// 字幕と、ずっと出す文字の、最後に使った見た目。次の作品でも同じ見た目から始められるよう、ブラウザーに残す。
// 残せないブラウザーでも、残らないだけで使える
const STORAGE_KEY = 'editor-last-looks'

function read(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return isRecord(saved) ? saved : {}
  } catch {
    return {}
  }
}

// 文字の大きさは向きによって違うので、向きごとに残す
function slotOf(kind: TextKind, orientation: MovieOrientation): string {
  return `${kind}:${orientation}`
}

// 最後に使った見た目。無ければ null（決まった見た目）
function recall(kind: TextKind, orientation: MovieOrientation): TextStyle | null {
  return parseTextStyle(read()[slotOf(kind, orientation)])
}

// 使った見た目を残す。null なら、決まった見た目に戻したものとして消す
function remember(kind: TextKind, style: TextStyle | null, orientation: MovieOrientation) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...read(), [slotOf(kind, orientation)]: style ?? undefined }))
  } catch {
    // 残せなくても、この画面の中では困らない
  }
}

export function useLastLook() {
  return { recall, remember }
}
