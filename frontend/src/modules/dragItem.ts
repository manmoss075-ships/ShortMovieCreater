// 画面の中でドラッグして受け渡すもの（Movie のタイムラインに、一覧からドラッグして入れるときなど）。
// DataTransfer に、この画面だけの種類（DRAG_TYPE）で JSON にして載せる

import type { Asset } from '../types/api.ts'

export const DRAG_TYPE = 'application/x-shortmoviecreater-item'

// 素材・タスクの一覧のできあがった動画（タスクのID）・保存したビート（ビートのID）
export type DragItem = { type: 'asset'; asset: Asset } | { type: 'video'; jobId: string } | { type: 'beat'; beatId: string }

export function writeDragItem(transfer: DataTransfer, item: DragItem): void {
  transfer.setData(DRAG_TYPE, JSON.stringify(item))
  transfer.effectAllowed = 'copy'
}

// 載っているものを読む。この画面のものでなければ null
export function readDragItem(transfer: DataTransfer): DragItem | null {
  const text = transfer.getData(DRAG_TYPE)
  if (!text) return null
  try {
    return JSON.parse(text) as DragItem
  } catch {
    return null
  }
}

// ドラッグ中（中身はまだ読めない）に、受け取れるもの（この画面のものか、ファイル）が載っているか
export function acceptsDrag(transfer: DataTransfer | null): boolean {
  return !!transfer && (transfer.types.includes(DRAG_TYPE) || transfer.types.includes('Files'))
}
