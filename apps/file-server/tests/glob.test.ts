import { expect, it } from 'vitest'
import { namePattern } from '../src/folders/glob.ts'

const fits = (pattern: string, at: string): boolean => namePattern(pattern).matches(at, at.split('/').pop() as string)

it.each([
  ['*.pdf', 'Pläne/Schnitte/S-101.PDF'],
  ['*S-101*', 'Pläne/S-101_D.pdf'],
  ['Pläne/**/*.pdf', 'Pläne/S-101.pdf'],
  ['Plaene/**/*.pdf', 'Pläne/a/b/S-101.pdf'],
  ['**/Schnitte/*', 'Pläne/Schnitte/S-101.pdf'],
  ['/Pläne/*.pdf', 'Pläne/a.pdf'],
  ['*.{pdf,dwg}', 'a.dwg'],
  ['{Pläne,Fotos}/*', 'Fotos/a.jpg'],
  ['S-10[1-3]*', 'S-102.pdf'],
  ['S-10[!1-3]*', 'S-104.pdf'],
  ['?-101.pdf', 'S-101.pdf'],
  ['*tuer*', 'Tu\u0308rliste.xlsx'],
  ['*Türliste*', 'TUERLISTE.xlsx'],
  ['a+b (1).pdf', 'a+b (1).pdf'],
  ['[offen.pdf', '[offen.pdf'],
  ['?😀[😀🙂]*.pdf', 'a😀🙂.pdf'],
  ['{S-{1,2}*,*.dwg}', 'S-2 alt.pdf'],
])('%s fits %s', (pattern, at) => expect(fits(pattern, at)).toBe(true))

it.each([
  ['Pläne/*.pdf', 'Pläne/a/b.pdf'],
  ['*.pdf', 'a.pdf.txt'],
  ['S-10[1-3]*', 'S-104.pdf'],
  ['?.pdf', 'ab.pdf'],
  ['*neue*', 'neu.pdf'],
])('%s does not fit %s', (pattern, at) => expect(fits(pattern, at)).toBe(false))

it.each(['*?*?*?*?*?*?*?*?#', '*a*a*a*a*a*a*a*a*a*a#', '**/**/**/**/**/**/a#', '{a,aa}{a,aa}{a,aa}{a,aa}{a,aa}{a,aa}{a,aa}{a,aa}*{a*,*a}*#', '*tue*tue*tue*tue*tue*tue*#'])('%s is done with a long name at once', (pattern) => {
  const matcher = namePattern(pattern)
  const began = performance.now()
  for (const name of ['a'.repeat(240), 'a/'.repeat(120), 'tüe'.repeat(80)]) expect(matcher.matches(name, name)).toBe(false)
  expect(performance.now() - began).toBeLessThan(200)
})
