import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ACCEPT, ACCEPT_AUDIO } from '../src/modules/asset.ts'
import { audioLast, fileKind, sortFiles, unusableMessage } from '../src/modules/fileDrop.ts'

// コンテナの中には frontend/ しか無いので、そこでは照合を飛ばす（CI では動く）
const BACKEND = new URL('../../backend/app/services/asset.py', import.meta.url)

const file = (name: string, type = '') => ({ name, type })

test('拡張子で種類を決める（大文字でも、MIME が空でも）', () => {
  assert.equal(fileKind(file('a.MOV')), 'video')
  assert.equal(fileKind(file('photo.v2.JPG')), 'image')
  assert.equal(fileKind(file('song.m4a', 'audio/x-m4a')), 'audio')
})

test('拡張子が無ければ、ブラウザーの伝える種類を見る', () => {
  assert.equal(fileKind(file('clip', 'video/mp4')), 'video')
  assert.equal(fileKind(file('clip', 'video/webm; codecs=vp9')), 'video')
})

test('使えないファイルは断る', () => {
  for (const item of [file('memo.pdf', 'application/pdf'), file('IMG.HEIC', 'image/heic'), file('フォルダー'), file('constructor', 'constructor'), file('mp4'), file('')]) {
    assert.equal(fileKind(item), null, item.name)
  }
})

test('まとめて落としたものを、もとの順のまま分ける', () => {
  const files = [file('a.mp3'), file('b.txt'), file('c.mp4'), file('d.png'), file('e.wav')]
  const { usable, unusable } = sortFiles(files)
  assert.deepEqual(usable.map((item) => item.name), ['a.mp3', 'c.mp4', 'd.png', 'e.wav'])
  assert.deepEqual(unusable.map((item) => item.name), ['b.txt'])
  assert.deepEqual(audioLast(usable).map((item) => item.name), ['c.mp4', 'd.png', 'a.mp3', 'e.wav'])
})

test('理由には、使えなかったファイルの名前を出す', () => {
  const message = unusableMessage([file('b.txt'), file('c.pdf')])
  assert.match(message.ja, /b\.txt、c\.pdf/)
  assert.match(message.en, /b\.txt, c\.pdf/)
})

test('ファイルを選ぶ画面で選べるものは、落としても使える', () => {
  for (const item of `${ACCEPT},${ACCEPT_AUDIO}`.split(',')) {
    assert.notEqual(fileKind(item.startsWith('.') ? file(`a${item}`) : file('a', item)), null, item)
  }
})

test('バックエンドが受け付ける拡張子と同じ', { skip: !existsSync(BACKEND) }, () => {
  const source = readFileSync(BACKEND, 'utf8').split('_TYPES = {')[1]?.split('}')[0] ?? ''
  const found = [...source.matchAll(/"\.(\w+)": \(AssetKind\.(\w+)/g)]
  assert.ok(found.length > 0)
  for (const [, extension, kind] of found) assert.equal(fileKind(file(`a.${extension}`)), kind?.toLowerCase())
})
