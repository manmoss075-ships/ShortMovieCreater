// 履歴の1件ごとに覚えておく、スクロールの位置。Vue も window も使わない

// 履歴の1件の番号 → ページの上からの位置（px）
export type ScrollMemory = Record<string, number>

// 覚えておく件数。これより古いものから忘れる
export const MAX_REMEMBERED = 100

// 履歴の1件に残した番号（history.state の entry）。無ければ、まだ開いたことのない1件なので null
export function entryOf(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('entry' in state)) return null
  return typeof state.entry === 'string' ? state.entry : null
}

// entry の位置を覚える。前に覚えた分は置き換え、いちばん新しいものとして数える
export function rememberScroll(memory: ScrollMemory, entry: string, top: number): ScrollMemory {
  const others = Object.entries(memory).filter(([key]) => key !== entry)
  return Object.fromEntries([...others, [entry, Math.max(0, Math.round(top))] as const].slice(-MAX_REMEMBERED))
}

// ブラウザーに残した文字列を読む。壊れていれば、何も覚えていないものとして扱う
export function parseScrollMemory(text: string | null): ScrollMemory {
  try {
    const saved: unknown = JSON.parse(text ?? '')
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter(([, top]) => typeof top === 'number' && Number.isFinite(top) && top >= 0))
  } catch {
    return {}
  }
}
