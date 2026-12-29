import assert from 'node:assert/strict'
import { test } from 'node:test'
import { VIDEO_KIND_LABELS } from '../src/modules/video.ts'

test('種類を残していない動画も「種類不明」とは出さない', () => {
  for (const label of Object.values(VIDEO_KIND_LABELS)) {
    assert.ok(label.ja && !label.ja.includes('不明'), label.ja)
    assert.ok(label.en && !/unknown/i.test(label.en), label.en)
  }
})
