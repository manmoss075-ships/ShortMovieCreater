import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entryOf, MAX_REMEMBERED, parseScrollMemory, rememberScroll, type ScrollMemory } from '../src/modules/scrollMemory.ts'

test('新しく開いた履歴には番号が無い', () => {
  assert.equal(entryOf(null), null)
  assert.equal(entryOf({}), null)
  assert.equal(entryOf({ entry: 3 }), null)
  assert.equal(entryOf({ entry: 'a' }), 'a')
})

test('同じ画面でも、履歴の1件ごとに別の位置を覚える', () => {
  const memory = rememberScroll(rememberScroll({}, 'a', 1200), 'b', 0)
  assert.deepEqual(memory, { a: 1200, b: 0 })
  assert.deepEqual(rememberScroll(memory, 'a', 10.4), { b: 0, a: 10 })
})

test('引っ張ったときの負の位置は、先頭として覚える', () => {
  assert.deepEqual(rememberScroll({}, 'a', -30), { a: 0 })
})

test('古いものから忘れる', () => {
  let memory: ScrollMemory = {}
  for (let i = 0; i <= MAX_REMEMBERED; i++) memory = rememberScroll(memory, `e${i}`, i)
  assert.equal(Object.keys(memory).length, MAX_REMEMBERED)
  assert.equal(memory.e0, undefined)
  assert.equal(memory[`e${MAX_REMEMBERED}`], MAX_REMEMBERED)
})

test('残した文字列が壊れていても読める', () => {
  assert.deepEqual(parseScrollMemory(null), {})
  assert.deepEqual(parseScrollMemory('{'), {})
  assert.deepEqual(parseScrollMemory('[1]'), {})
  assert.deepEqual(parseScrollMemory('{"a":12,"b":"x","c":-1}'), { a: 12 })
})
