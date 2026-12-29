import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// 画面の記号は、AppIcon.vue の線のアイコンだけを使う。絵文字・文字の記号・手書きの SVG が戻らないよう、ここで見張る
const SRC = new URL('../src/', import.meta.url)

// 絵文字と、記号に使われやすい文字。「…」「·」と、かけ算の「×」（数字の間）は文の一部なので見ない
const SYMBOL = /[\u2190-\u21ff\u2300-\u23ff\u2460-\u24ff\u2500-\u27bf\u27c0-\u27ff\u2900-\u297f\u2b00-\u2bff\u{1f000}-\u{1faff}‹›＋⋯♪]/u
// キーの表記はそのまま書いてよい
const KEYS = /[⌘⌥⇧⌃]|[↑↓←→]{2}|Alt＋|⌘＋/gu

function filesIn(directory: string, extension: string) {
  return readdirSync(new URL(directory, SRC), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(extension))
    .map((name) => ({ name: directory + name, text: readFileSync(new URL(directory + name, SRC), 'utf8') }))
}

function withoutComments(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ''))
    .replace(/(^|\s)\/\/.*$/gm, '$1')
}

const components = filesIn('components/', '.vue')

test('絵文字と文字の記号を、画面に出さない', () => {
  const found: string[] = []
  for (const { name, text } of [...components, ...filesIn('modules/', '.ts'), ...filesIn('composables/', '.ts'), ...filesIn('styles/', '.css')]) {
    for (const [index, line] of withoutComments(text).split('\n').entries()) {
      if (SYMBOL.test(line.replace(KEYS, ''))) found.push(`${name}:${index + 1} ${line.trim()}`)
    }
  }
  assert.deepEqual(found, [])
})

test('SVG を手で書かない', () => {
  assert.deepEqual(components.filter(({ text }) => text.includes('<svg')).map(({ name }) => name), [])
})

test('記号だけのボタンは IconButton で作る（名前を必ず付けるため）', () => {
  const found: string[] = []
  for (const { name, text } of components) {
    if (name.endsWith('/IconButton.vue')) continue
    if (/class="[^"]*button-icon/.test(text)) found.push(`${name}: button-icon`)
    // 中身が、アイコンか半角の記号だけのボタン
    for (const [button] of withoutComments(text).matchAll(/<button\b(?:[^>"']|"[^"]*"|'[^']*')*>\s*(?:<AppIcon\b(?:[^>"']|"[^"]*"|'[^']*')*\/>|[+−×x-])\s*<\/button>/g)) found.push(`${name}: ${button.slice(0, 80)}`)
  }
  assert.deepEqual(found, [])
})
