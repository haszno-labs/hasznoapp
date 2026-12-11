import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  extractFirstImage,
  isAllowedImageUrl,
  parseReleaseBody,
  releaseApiUrl,
  renderMarkdown,
  shouldShowWhatsNew
} from './whats-new-logic'
import { formatReport, redact, reportFileName, stripUrl } from './diagnostics-logic'

test('markdown: headings, bullets, bold, links', () => {
  const h = renderMarkdown('## Új\n- **gyors** keresés\n- [doksi](https://haszno.com/x?a=1&b=2)\n\nszöveg')
  assert.match(h, /<h5>Új<\/h5>/)
  assert.match(h, /<ul><li><strong>gyors<\/strong> keresés<\/li>/)
  assert.match(h, /<a href="https:\/\/haszno\.com\/x\?a=1&amp;b=2" data-ext="1">doksi<\/a>/)
  assert.match(h, /<p>szöveg<\/p>/)
})

test('markdown: XSS is escaped or dropped', () => {
  const evil = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '[x](javascript:alert(1))',
    '[x](https://a.com/"onmouseover="alert(1))',
    '# <b onclick=x>t</b>',
    '![a](https://evil.com/x.png)',
    '**<i>**'
  ].join('\n')
  const h = renderMarkdown(evil)
  assert.ok(!/<script|<img|<b |<i>/i.test(h), h)
  assert.ok(!/href="javascript/i.test(h))
  assert.ok(!/ onmouseover=|"onmouseover/.test(h.replace(/&quot;/g, '')) || !/<a [^>]*onmouseover/.test(h))
  // every anchor has exactly the allowed attributes
  for (const m of h.matchAll(/<a ([^>]*)>/g)) assert.match(m[1], /^href="https:\/\/[^"<>]*" data-ext="1"$/)
})

test('markdown: html comments removed', () => {
  assert.equal(renderMarkdown('<!-- secret -->hello'), '<p>hello</p>')
})

test('images: only github attachments and raw.githubusercontent', () => {
  assert.ok(isAllowedImageUrl('https://github.com/user-attachments/assets/abc'))
  assert.ok(isAllowedImageUrl('https://raw.githubusercontent.com/o/r/main/a.png'))
  assert.ok(!isAllowedImageUrl('https://evil.com/a.png'))
  assert.ok(!isAllowedImageUrl('http://github.com/user-attachments/assets/abc'))
  assert.ok(!isAllowedImageUrl('https://github.com.evil.com/user-attachments/x'))
  assert.ok(!isAllowedImageUrl('https://user@github.com/user-attachments/x'))
  assert.equal(
    extractFirstImage('![x](https://evil.com/a.png)\n![y](https://github.com/user-attachments/assets/1)'),
    'https://github.com/user-attachments/assets/1'
  )
  assert.equal(extractFirstImage('<img src="https://raw.githubusercontent.com/a/b/c.png">'), 'https://raw.githubusercontent.com/a/b/c.png')
  assert.equal(extractFirstImage('nincs kép'), null)
})

test('release helpers', () => {
  assert.equal(parseReleaseBody({ body: ' ' }), null)
  assert.equal(parseReleaseBody({ body: 'x' }), 'x')
  assert.equal(parseReleaseBody(null), null)
  assert.equal(shouldShowWhatsNew('', '0.2.0'), false)
  assert.equal(shouldShowWhatsNew('0.2.0', '0.2.0'), false)
  assert.equal(shouldShowWhatsNew('0.1.1', '0.2.0'), true)
  assert.equal(releaseApiUrl('0.2.0'), 'https://api.github.com/repos/haszno-labs/hasznoapp/releases/tags/v0.2.0')
  assert.equal(releaseApiUrl('../x'), null)
})

test('redact: secrets and query strings never survive', () => {
  const r = redact('Cookie: session=abc123\nAuthorization: Bearer abcdefghijkl\ntoken=xyz https://haszno.com/a?token=1&x=2')
  assert.ok(!/abc123|abcdefghijkl|xyz|token=1/.test(r), r)
  assert.ok(!redact('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.sig').includes('eyJ'))
  assert.equal(stripUrl('https://u:p@haszno.com/app?x=1#h'), 'https://haszno.com/app')
})

test('formatReport redacts values and names the file by date', () => {
  const t = formatReport([{ title: 'T', rows: [{ label: 'A', value: 'token=secret' }, { label: 'B', value: 'ok' }] }], new Date(0))
  assert.match(t, /== T ==/)
  assert.match(t, /B: ok/)
  assert.ok(!t.includes('secret'))
  assert.match(reportFileName(new Date(2026, 11, 5)), /^haszno-diagnosztika-2026-12-05\.txt$/)
})
