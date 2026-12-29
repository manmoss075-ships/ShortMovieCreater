import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextMenuIndex, placePopup } from '../src/modules/popup.ts'

const SCREEN = { width: 1000, height: 600 }
const SIZE = { width: 200, height: 100 }

test('ボタンの下に、左端・真ん中・右端をそろえて置く', () => {
  const button = { left: 400, top: 100, width: 40, height: 40 }
  assert.deepEqual(placePopup(button, SIZE, SCREEN), { left: 400, top: 144, maxHeight: 452 })
  assert.equal(placePopup(button, SIZE, SCREEN, { align: 'center' }).left, 320)
  assert.equal(placePopup(button, SIZE, SCREEN, { align: 'end' }).left, 240)
})

test('下に入りきらなければ上に置き、画面の端からはみ出さない', () => {
  const button = { left: 950, top: 550, width: 40, height: 40 }
  assert.deepEqual(placePopup(button, SIZE, SCREEN), { left: 796, top: 446, maxHeight: 542 })
})

test('上にも下にも入りきらなければ、広いほうに置いて高さを縮める', () => {
  const button = { left: 0, top: 400, width: 40, height: 40 }
  assert.deepEqual(placePopup(button, { width: 200, height: 900 }, SCREEN), { left: 4, top: 4, maxHeight: 392 })
})

test('右クリックした点では、縮めずに画面の中へずらす', () => {
  const point = { left: 990, top: 590, width: 0, height: 0 }
  assert.deepEqual(placePopup(point, SIZE, SCREEN, { overlap: true }), { left: 796, top: 496, maxHeight: 592 })
})

test('メニューの中は ↑↓ で端までいくと反対へ回り、Home・End で端へ移る', () => {
  assert.equal(nextMenuIndex('ArrowDown', -1, 3), 0)
  assert.equal(nextMenuIndex('ArrowDown', 2, 3), 0)
  assert.equal(nextMenuIndex('ArrowUp', 0, 3), 2)
  assert.equal(nextMenuIndex('Home', 2, 3), 0)
  assert.equal(nextMenuIndex('End', 0, 3), 2)
  assert.equal(nextMenuIndex('a', 0, 3), null)
  assert.equal(nextMenuIndex('ArrowDown', 0, 0), null)
})
