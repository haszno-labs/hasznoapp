import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { claudeConsents } from './main/consents'

test('what Claude Code still asks about, read from its settings and never written', async (t) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'consents-')))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const projects = ['bolt', 'bogre', 'belso/mappa'].map((name) => ({ id: name, name, path: path.join(home, name) }))
  const look = async (config?: string) => (await claudeConsents(projects, config, home))
  const file = path.join(home, '.claude.json')

  // Never started: nobody is signed in and nothing is trusted.
  assert.deepEqual([(await look())?.signedIn, (await look())?.folders.map((f) => f.trusted)], [false, [false, false, false]])
  const text = JSON.stringify({ oauthAccount: { emailAddress: 'anna@pelda.hu' }, projects: { [projects[0]!.path]: { hasTrustDialogAccepted: true }, [projects[1]!.path]: { hasTrustDialogAccepted: false }, [path.join(home, 'belso')]: { hasTrustDialogAccepted: true } } })
  fs.writeFileSync(file, text)
  const found = await look()
  assert.deepEqual([found?.signedIn, found?.folders.map((f) => f.trusted)], [true, [true, false, true]])
  // Nothing of the account goes further.
  assert.equal(JSON.stringify(found).includes('anna'), false)
  assert.equal(fs.readFileSync(file, 'utf8'), text)
  // A profile of its own has a file of its own.
  assert.equal((await look(path.join(home, 'profil')))?.signedIn, false)
  fs.writeFileSync(file, '{ half')
  assert.equal(await look(), null)
})
