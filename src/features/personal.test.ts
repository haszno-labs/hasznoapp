import test from 'node:test'
import assert from 'node:assert/strict'
import { maskPersonal, personalIn } from './personal'

test('other people\'s data in a text is found and hidden, by kind', () => {
  const cases: [string, string, string[]][] = [
    ['Írj ide: anna.kiss+bolt@pelda.co.hu.', 'Írj ide: [e-mail].', ['e-mail-cím']],
    ['Hívd: +36 30 123 4567, 06-1-234-5678 vagy 06301234567', 'Hívd: [telefonszám], [telefonszám] vagy [telefonszám]', ['telefonszám']],
    ['Tel.: (06) 20/123-4567; +43 664 1234567; 0036 70 123 45 67', 'Tel.: [telefonszám]; [telefonszám]; [telefonszám]', ['telefonszám']],
    ['Szám: 30/123-4567.', 'Szám: [telefonszám].', ['telefonszám']],
    ['Küldd ide: 1052 Budapest, Váci utca 12/b, holnap', 'Küldd ide: [lakcím], holnap', ['lakcím']],
    ['Cím: 6720 Szeged, Dugonics tér 13. és kész', 'Cím: [lakcím]. és kész', ['lakcím']],
    ['7621 Pécs, Honvéd sor 3', '[lakcím]', ['lakcím']],
    ['A Petőfi Sándor u. 4 alatt', '[lakcím] alatt', ['lakcím']],
    ['Nézd: /Users/Kiss Anna/Asztal/a.xlsx és C:\\Users\\anna\\b', 'Nézd: /Users/[név]/Asztal/a.xlsx és C:\\Users\\[név]\\b', ['felhasználónév egy útvonalban']]
  ]
  for (const [text, masked, kinds] of cases) assert.deepEqual([maskPersonal(text), personalIn(text)], [masked, kinds], text)
})

test('ordinary work words stay as they are', () => {
  for (const text of [
    'Nézd meg az 1024-es rendelést, 12 500 Ft felett 10% kedvezmény.', 'A 30 legjobb termék 2026-12-26 és 2027. 01. 15. között', 'Cikkszám: 5901234123457, ára 1 234 567 Ft', 'Időpont: 18:00, H–P 8-17',
    'Minden sor 3 elemből álljon', 'Írj a https://haszno.com/app/rendelesek oldalról', 'Az EAN 20 300 400 darab', 'Két út van: 1. olcsóbb, 2. gyorsabb', '@haszno és #akció'
  ]) assert.deepEqual([maskPersonal(text), personalIn(text)], [text, []], text)
})
