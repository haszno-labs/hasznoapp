import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'
import { toHttpsUrl } from './deeplinks-logic'
import { NAV_PAGES } from './palette-logic'

test('launcher actions: listed, and every link opens a known page', () => {
  const yml = readFileSync(path.join(__dirname, '..', '..', 'electron-builder.yml'), 'utf8')
  const listed = /Actions: "([^"]+)"/.exec(yml)?.[1].split(';').filter(Boolean) ?? []
  const actions = [...yml.matchAll(/^ {6}(\w+):\r?\n {8}Name: (.+?)\r?\n {8}Exec: hasznoapp (\S+)/gm)]
  assert.deepEqual(actions.map((m) => m[1]), listed)
  assert.equal(actions.length, 3)
  for (const [, , name, link] of actions) {
    const url = toHttpsUrl(link, 'https://haszno.com')
    assert.ok(url, link)
    assert.equal(NAV_PAGES.find((p) => p.path === new URL(url).pathname)?.title, name)
  }
})
