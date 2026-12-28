import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { foldName, foldedPattern } from '../src/folders/names.ts'
import { searchExact, searchPages, type Search } from '../src/text/lines.ts'
import { cleanPage, exactExpression, foldPage, regexExpression, wholeWords } from '../src/text/wording.ts'

const finds = (wording: string, page: string): boolean => exactExpression(wording)?.test(foldPage(cleanPage(page)).key) ?? false

describe('a word torn at the end of a line', () => {
  const cases = JSON.parse(readFileSync(new URL('../../../packages/knowledge-layer/tests/fixtures/torn_words.json', import.meta.url), 'utf8')) as { stored: string; searched: string }[]
  it.each(cases)('is whole again as in the workspace: $stored', ({ stored, searched }) => {
    expect(wholeWords(stored.replace(/\r\n/g, '\n'))).toBe(searched)
  })
})

describe('exact wording', () => {
  it.each([
    ['Tür', 'die TÜR T04'],
    ['Tür', 'eine Tu\u0308r'],
    ['Tür', 'eine Tuer'],
    ['Tuer', 'eine Tür'],
    ['Tur', 'eine Tür'],
    ['Maßnahme', 'MASSNAHME'],
    ['Massnahme', 'eine Maßnahme'],
    ['café', 'das Cafe'],
    ['Brandschutzkonzept', 'das Brand\u00adschutz-\nkonzept'],
    ['Treppe im Erdgeschoss', 'Treppe\n  im\u00a0Erdgeschoss'],
    ['OIB-Richtlinie', 'OIB-\nRichtlinie 2'],
    ['OIB-Richtlinie', 'OIB–Richtlinie 2'],
    ['REI 90', 'Wand REI90'],
    ['REI90', 'Wand REI 90'],
    ['T04', 'T 04 fehlt'],
    ['EI2 30-C', 'EI2 30 - C'],
    ['2024-017', 'Zahl 2024 - 017'],
    ['a.b (c)', 'A.B (C)'],
    ['Fluchtweg', 'Fluchtweg'],
    ['fi', 'ﬁnden'],
  ])('%s is found in “%s”', (wording, page) => expect(finds(wording, page)).toBe(true))

  it.each([
    ['neue', 'das ist neu'],
    ['T04', 'der Rest 04'],
    ['an der', 'andere'],
    ['a.b', 'axb'],
  ])('%s is not found in “%s”', (wording, page) => expect(finds(wording, page)).toBe(false))

  it('gives up at once on a dashed line', () => {
    const began = performance.now()
    expect(finds(`${'-'.repeat(40)} x`, '- '.repeat(200))).toBe(false)
    expect(finds('- - -', 'a - - - b')).toBe(true)
    expect(performance.now() - began).toBeLessThan(500)
  })

  it('has nothing to look for in blanks', () => expect(exactExpression(' \u00ad ')).toBeNull())
})

const search = (expression: RegExp, more: Partial<Search> = {}): Search => ({ expression, mode: 'exact', context: 0, lines: 10, ...more })

describe('what a search shows', () => {
  const pages = [cleanPage('Erste Zeile\nDie Tür T04 wird als EI2 30-C\nausgeführt.\nLetzte Zeile'), 'nichts', cleanPage('Tür T04 und Tür T05')]
  const keys = pages.map((page) => foldPage(page).key)

  it('names page, count and the lines as they stand there', () => {
    expect(searchExact(keys, () => pages, search(exactExpression('tuer') as RegExp))).toEqual({
      count: 3,
      pages: [1, 3],
      lines: [{ page: 1, text: 'Die Tür T04 wird als EI2 30-C' }, { page: 3, text: 'Tür T04 und Tür T05' }],
    })
  })

  it('gives wording over a line end both lines, and context around it', () => {
    expect(searchExact(keys, () => pages, search(exactExpression('30-C ausgeführt') as RegExp)).lines).toEqual([{ page: 1, text: 'Die Tür T04 wird als EI2 30-C\nausgeführt.' }])
    expect(searchExact(keys, () => pages, search(exactExpression('EI2') as RegExp, { context: 1 })).lines).toEqual([{ page: 1, text: 'Erste Zeile\nDie Tür T04 wird als EI2 30-C\nausgeführt.' }])
  })

  it('shortens an endless line around what was found', () => {
    const page = `${'x '.repeat(5000)}Schlüssel${' y'.repeat(5000)}`
    const [line] = searchExact([foldPage(page).key], () => [page], search(exactExpression('schluessel') as RegExp)).lines
    expect(line?.text).toMatch(/^… +x .*Schlüssel.* y +…$/)
    expect(line?.text.length).toBeLessThan(1300)
  })

  it('reads the expressions people write for other programs', () => {
    expect(searchPages(pages, search(regexExpression('(?i)tür\\s+T0\\d'), { mode: 'regex' })).count).toBe(3)
    expect(searchPages(pages, search(regexExpression('(?P<door>T0[45])\\-?'), { mode: 'regex' })).count).toBe(3)
    expect(searchPages(pages, search(regexExpression('^Letzte'), { mode: 'regex' })).lines).toEqual([{ page: 1, text: 'Letzte Zeile' }])
    expect(searchPages(pages, search(regexExpression('x*'), { mode: 'regex' })).count).toBe(0)
    expect(() => regexExpression('(')).toThrow()
  })
})

it('folds names so that umlauts keep apart from two letters', () => {
  expect(foldName('TÜRLISTE Neu.PDF')).toBe('türliste neu.pdf')
  expect(new RegExp(`^${foldedPattern(foldName('Tuerliste'))}$`, 'u').test(foldName('Türliste'))).toBe(true)
  expect(new RegExp(`^${foldedPattern(foldName('neue'))}$`, 'u').test(foldName('neu'))).toBe(false)
})
