import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// 文字・余白・角丸は styles/tokens.css の変数だけを使う。1画面だけ違う大きさが混ざらないよう、ここで見張る
const STYLES = new URL('../src/styles/', import.meta.url)
const COMPONENTS = new URL('../src/components/', import.meta.url)
const PROPERTY = /^\s*(font-size|gap|(?:row|column)-gap|padding(?:-[a-z]+)*|border(?:-[a-z]+)*-radius): ([^;]+);/

// 決まりの外の値。増やすときは、理由も書く
const EXCEPTIONS = new Set([
  'assets.css font-size: 2.5rem', // 音声の素材のカードに、絵の代わりに出す音符
])

const styles = readdirSync(STYLES)
  .filter((name) => name.endsWith('.css'))
  .map((name) => ({ name, css: readFileSync(new URL(name, STYLES), 'utf8') }))

test('文字・余白・角丸に、決まりの外の値を書かない', () => {
  const found: string[] = []
  for (const { name, css } of styles) {
    for (const [index, line] of css.split('\n').entries()) {
      const match = PROPERTY.exec(line)
      if (!match) continue
      const [, property, value = ''] = match
      // 0 と、細い線の 1〜2px と、丸だけは、そのまま書いてよい
      const rest = value.replace(/var\([^)]*\)/g, '').replace(/(?<![\d.])(0|1px|2px|50%|999px)(?![\d.%a-z])/g, '')
      if (/\d/.test(rest) && !EXCEPTIONS.has(`${name} ${property}: ${value}`)) found.push(`${name}:${index + 1} ${property}: ${value}`)
    }
  }
  assert.deepEqual(found, [])
})

test('文字の太さは 400・500・700 だけ', () => {
  const found: string[] = []
  for (const { name, css } of styles) {
    for (const [text, weight = ''] of css.matchAll(/font-weight: (\d+)/g)) if (!['400', '500', '700'].includes(weight)) found.push(`${name} ${text}`)
  }
  assert.deepEqual(found, [])
})

test('使っている大きさの変数は、すべて定義がある', () => {
  const css = styles.map((style) => style.css).join('\n')
  // 面ごとに変える --button-face・--field は、無いときの値を付けて使う
  const used = new Set([...css.matchAll(/var\(--((?:text|space|radius|button|panel|rail)-?[\w-]*)\)/g)].map(([, name]) => name))
  assert.ok(used.size > 10)
  assert.deepEqual([...used].filter((name) => !css.includes(`--${name}: `)), [])
})

test('ボタンに、無くしたクラスを使わない', () => {
  const found: string[] = []
  for (const name of readdirSync(COMPONENTS)) {
    const text = readFileSync(new URL(name, COMPONENTS), 'utf8')
    for (const [tag] of text.matchAll(/<(?:button|a)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
      if (/class="[^"]*(?<![-\w])(quiet-button|plain|link|icon-button|primary-button)(?![-\w])/.test(tag)) found.push(`${name}: ${tag.slice(0, 80)}`)
    }
  }
  assert.deepEqual(found, [])
})
