// ボタンの名前やメニューのような、画面の上に重ねるものの置き場所の計算。単位はすべて px（画面の左上から）

export type Box = { left: number; top: number; width: number; height: number }
export type Size = { width: number; height: number }

// 画面の端との間に、少なくとも空ける幅
const MARGIN = 4

// anchor（ボタンや、右クリックした点）の下に置く。下に入りきらず、上のほうが広ければ上に置く。横は画面の中に収める。
// overlap を付けると、anchor を避けて縮めずに、画面の中へずらす（右クリックした点に出すメニュー）
export function placePopup(
  anchor: Box,
  size: Size,
  screen: Size,
  { align = 'start', gap = MARGIN, overlap = false }: { align?: 'start' | 'center' | 'end'; gap?: number; overlap?: boolean } = {},
): { left: number; top: number; maxHeight: number } {
  const shift = align === 'start' ? 0 : align === 'center' ? (anchor.width - size.width) / 2 : anchor.width - size.width
  const left = clamp(anchor.left + shift, screen.width - size.width)
  if (overlap) return { left, top: clamp(anchor.top, screen.height - size.height), maxHeight: screen.height - MARGIN * 2 }

  const below = screen.height - MARGIN - (anchor.top + anchor.height + gap)
  const above = anchor.top - gap - MARGIN
  if (size.height <= below || below >= above) return { left, top: anchor.top + anchor.height + gap, maxHeight: Math.max(0, below) }
  return { left, top: anchor.top - gap - Math.min(size.height, above), maxHeight: Math.max(0, above) }
}

function clamp(value: number, end: number): number {
  return Math.max(MARGIN, Math.min(value, end - MARGIN))
}

// メニューの中で、キーを押したときに移る先（項目の番号）。動かさないキーなら null。current は今の番号（どこにもいなければ -1）
export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count === 0) return null
  if (key === 'ArrowDown') return (current + 1) % count
  if (key === 'ArrowUp') return current <= 0 ? count - 1 : current - 1
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return null
}
