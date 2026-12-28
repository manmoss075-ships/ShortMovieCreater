// 動画のコマを時間に沿って並べるときの、間隔と位置の計算。Vue も fetch も使わない

// コマの間隔（秒）。倍率を変えても取ったコマを使い回せるよう、きりのよい秒だけにする
export const FRAME_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500]
// 1つの間隔の幅が、コマの幅のこの割合より狭くならないようにする（狭いと、絵の一部しか見えない）
const MIN_FRAME_PART = 0.75

// 並べるコマの間隔（秒）。frameWidth は、並べる高さにしたときのコマの幅（px）
export function frameStep(pxPerSecond: number, frameWidth: number): number {
  return FRAME_STEPS.find((step) => step * pxPerSecond >= frameWidth * MIN_FRAME_PART) ?? 500
}

// 並べるコマの1つ。left・width は帯の左端からの px。
// seconds はもとの動画の何秒目のコマか。null なら、使い始めの位置のコマ
export type FilmCell = { key: number; seconds: number | null; left: number; width: number }

// もとの start 秒目から seconds 秒の帯のうち、from〜to（px）に出すコマを並べる。
// コマは、もとの動画の step 秒ごとの位置に置く。間隔がコマの幅より広ければ、同じコマを繰り返して埋める。
// 帯の頭にかかる間隔のコマは、使い始めより前のもの（別の場面かもしれない）なので、使い始めの位置のコマにする
export function filmCells(
  film: { start: number; seconds: number; pxPerSecond: number; step: number; frameWidth: number },
  from: number,
  to: number,
): FilmCell[] {
  const stepWidth = film.step * film.pxPerSecond
  const copies = Math.max(1, Math.round(stepWidth / film.frameWidth))
  const cellWidth = stepWidth / copies
  const total = film.seconds * film.pxPerSecond
  // もとの頭から、帯の左端までの px
  const origin = film.start * film.pxPerSecond
  const left = Math.max(0, from)
  const right = Math.min(total, to)
  if (right <= left || !(cellWidth > 0)) return []

  const cells: FilmCell[] = []
  const last = Math.ceil((origin + right) / cellWidth - 1e-6)
  for (let index = Math.floor((origin + left) / cellWidth + 1e-6); index < last; index += 1) {
    const at = Math.floor(index / copies) * film.step
    // 隣との間に隙間が見えないよう、両端を px にそろえる
    const start = Math.round(Math.max(0, index * cellWidth - origin))
    const end = Math.round(Math.min(total, (index + 1) * cellWidth - origin))
    if (end > start) cells.push({ key: index, seconds: at < film.start - 1e-6 ? null : at, left: start, width: end - start })
  }
  return cells
}
