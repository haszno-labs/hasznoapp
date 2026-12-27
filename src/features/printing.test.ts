import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPrintJobs, isKnownPrinter, isLabelDownload, isLabelError, isLabelUrl, lpArgs, notPrinted, safeLabelFilename } from './printing-logic'

const O = 'https://haszno.com'

test('isLabelUrl matches only the label routes on the app origin', () => {
  assert.equal(isLabelUrl(`${O}/api/fulfilment/orders/12/label/download`, O), true)
  assert.equal(isLabelUrl(`${O}/api/fulfilment/mock-label/12`, O), true)
  assert.equal(isLabelUrl(`${O}/api/fulfilment/orders/x/label/download`, O), false)
  assert.equal(isLabelUrl(`${O}/api/invoices/12.pdf`, O), false)
  assert.equal(isLabelUrl('https://evil.example/api/fulfilment/mock-label/1', O), false)
  assert.equal(isLabelUrl('garbage', O), false)
})

test('many labels in one file are labels too, and nothing else beside them', () => {
  const url = `${O}/api/fulfilment/labels/download?orders=3,2,1`
  assert.equal(isLabelUrl(url, O), true)
  assert.equal(isLabelDownload([url], 'application/pdf', 'cimkek-2026-12-26-3db.pdf', O), true)
  assert.equal(isLabelError([url], 'application/json', O), true)
  for (const near of [
    `${O}/api/fulfilment/labels`, `${O}/api/fulfilment/labels/today`, `${O}/api/fulfilment/labels/printed`, `${O}/api/fulfilment/labels/download/3`,
    `${O}/api/fulfilment/labels/downloads?orders=3`, `${O}/api/fulfilment/3/labels/download`, `${O}/x?u=/api/fulfilment/labels/download`,
    'https://evil.example/api/fulfilment/labels/download?orders=3', 'http://haszno.com/api/fulfilment/labels/download?orders=3',
  ]) assert.equal(isLabelUrl(near, O), false, near)
})

test('a print that broke off says what is out already', () => {
  assert.equal(notPrinted('ZD220'), 'A címke nyomtatása nem sikerült (ZD220), ezért megnyitottam.')
  assert.equal(notPrinted('ZD220', { done: 3, of: 5 }), 'Az első 3 oldal kiment a nyomtatóra (ZD220), a többi 2 nem. Megnyitottam a fájlt: azokat onnan nyomtasd ki.')
})

test('the app is busy until the last label is at the printer, or has failed', async () => {
  const jobs = createPrintJobs()
  const ends: ((err?: Error) => void)[] = []
  const work = () => new Promise<void>((done, fail) => ends.push((err) => { if (err) fail(err); else done() }))
  assert.equal(jobs.busy(), false)
  const all = [jobs.during(work), jobs.during(work)]
  assert.equal(jobs.busy(), true)
  ends[0]!()
  await all[0]
  assert.equal(jobs.busy(), true)
  ends[1]!(new Error('no paper'))
  await assert.rejects(all[1]!)
  assert.equal(jobs.busy(), false)
})

test('isLabelDownload needs PDF and a label URL in the chain', () => {
  const chain = [`${O}/api/fulfilment/orders/5/label/download`, `${O}/api/fulfilment/mock-label/5`]
  assert.equal(isLabelDownload(chain, 'application/pdf', 'cimke-5.pdf', O), true)
  assert.equal(isLabelDownload(chain, '', 'cimke-5.pdf', O), true)
  assert.equal(isLabelDownload(chain, 'text/html', 'x.html', O), false)
  assert.equal(isLabelDownload([`${O}/api/invoice/1.pdf`], 'application/pdf', 'szamla.pdf', O), false)
})

test('isLabelError: the answer of a label route that is no label', () => {
  const chain = [`${O}/api/fulfilment/orders/5/label/download`]
  assert.equal(isLabelError(chain, 'application/json; charset=UTF-8', O), true)
  assert.equal(isLabelError(chain, 'text/html', O), true)
  assert.equal(isLabelError(chain, 'application/pdf', O), false)
  assert.equal(isLabelError(chain, 'application/octet-stream', O), false)
  assert.equal(isLabelError([`${O}/api/orders/export`], 'application/json', O), false)
})

test('safeLabelFilename sanitises', () => {
  assert.equal(safeLabelFilename('cimke-5.pdf'), 'cimke-5.pdf')
  assert.equal(safeLabelFilename('../../etc/passwd'), 'passwd.pdf')
  assert.equal(safeLabelFilename('címke árvíz.pdf'), 'cimke_arviz.pdf')
  assert.equal(safeLabelFilename('...'), 'cimke.pdf')
  assert.equal(safeLabelFilename('-rf'), 'rf.pdf')
})

test('lpArgs separates options from the file', () => {
  assert.deepEqual(lpArgs('Zebra', '/tmp/a.pdf'), ['-d', 'Zebra', '--', '/tmp/a.pdf'])
})

test('isKnownPrinter', () => {
  assert.equal(isKnownPrinter('A', ['A', 'B']), true)
  assert.equal(isKnownPrinter('C', ['A']), false)
  assert.equal(isKnownPrinter(null, ['A']), false)
})
