import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_PROJECT_TITLE_LENGTH, projectStatus, projectTitleOf } from '../src/modules/project.ts'

test('作品の名前から、動画・画像・音声の拡張子を除く', () => {
  assert.equal(projectTitleOf('冬の海.mov'), '冬の海')
  assert.equal(projectTitleOf('IMG_0001.MOV'), 'IMG_0001')
  assert.equal(projectTitleOf('a.b.mp4'), 'a.b')
  assert.equal(projectTitleOf('photo.jpeg'), 'photo')
})

test('拡張子ではない点は残す', () => {
  assert.equal(projectTitleOf('旅の記録 Vol.2'), '旅の記録 Vol.2')
  assert.equal(projectTitleOf('曲 feat. だれか'), '曲 feat. だれか')
  assert.equal(projectTitleOf('.mov'), '.mov')
})

test('長い名前は、付けられる長さに切る', () => {
  assert.equal(projectTitleOf(`${'あ'.repeat(300)}.mp4`).length, MAX_PROJECT_TITLE_LENGTH)
})

test('書き出しの状態は、書き出していない・書き出した・書き出したあとに変えた、の3つ', () => {
  assert.equal(projectStatus({ exports: [], changed: false }).ja, '編集中')
  assert.equal(projectStatus({ exports: ['a'], changed: false }).ja, '書き出し済み')
  assert.equal(projectStatus({ exports: ['a'], changed: true }).ja, '変更あり')
})
