import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isKnownPrinter, isLabelDownload, isLabelError, isLabelUrl, lpArgs, safeLabelFilename } from './printing-logic'

const O = 'https://haszno.com'

test('isLabelUrl matches only the label routes on the app origin', () => {
  assert.equal(isLabelUrl(`${O}/api/fulfilment/orders/12/label/download`, O), true)
  assert.equal(isLabelUrl(`${O}/api/fulfilment/mock-label/12`, O), true)
  assert.equal(isLabelUrl(`${O}/api/fulfilment/orders/x/label/download`, O), false)
  assert.equal(isLabelUrl(`${O}/api/invoices/12.pdf`, O), false)
  assert.equal(isLabelUrl('https://evil.example/api/fulfilment/mock-label/1', O), false)
  assert.equal(isLabelUrl('garbage', O), false)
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
