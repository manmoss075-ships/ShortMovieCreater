import assert from 'node:assert/strict'
import { test } from 'node:test'
import { currentLink, hashOf, parseHash } from '../src/modules/navigation.ts'

const ID = '0123456789abcdef0123456789abcdef'

test('最初に開いたとき・知らない URL・今は無い画面の URL では、制作の始めの画面を開く', () => {
  for (const hash of ['', '#', '#/', '#/new', '#/nothing', '#/shorts', '#/jobs']) assert.deepEqual(parseHash(hash), { tab: 'new', projectId: null }, hash)
})

test('作品の一覧と、1つの作品の URL を見分ける', () => {
  assert.deepEqual(parseHash('#/projects'), { tab: 'projects', projectId: null })
  assert.deepEqual(parseHash(`#/projects/${ID}`), { tab: 'project', projectId: ID })
  // IDの形でなければ、一覧を開く
  assert.deepEqual(parseHash('#/projects/none'), { tab: 'projects', projectId: null })
})

test('画面の URL を読むと、同じ画面に戻る', () => {
  for (const tab of ['new', 'projects', 'assets', 'beats', 'settings', 'guide'] as const) assert.equal(parseHash(hashOf({ tab })).tab, tab)
  assert.equal(hashOf({ tab: 'project', projectId: ID }), `#/projects/${ID}`)
})

test('作品を直している間は、ヘッダーの「制作」にいる', () => {
  assert.equal(currentLink('new'), 'new')
  assert.equal(currentLink('project'), 'new')
  assert.equal(currentLink('projects'), 'projects')
})

test('使い方は、今の URL と、設定の中のタブだったころの URL のどちらでも開く', () => {
  assert.equal(hashOf({ tab: 'guide' }), '#/guide')
  assert.deepEqual(parseHash('#/guide'), { tab: 'guide', projectId: null })
  assert.deepEqual(parseHash('#/settings/guide'), { tab: 'guide', projectId: null })
  assert.equal(currentLink('guide'), 'guide')
})
