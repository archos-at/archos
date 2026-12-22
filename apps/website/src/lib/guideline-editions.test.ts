import { describe, expect, test } from 'bun:test'
import shapes from '../data/territory-shapes.json'
import copy from '../i18n/pages/guideline-editions'
import {
  CHECKED_ON,
  editionGroups,
  editionText,
  ENERGY_GUIDELINE,
  FAMILY_GUIDELINE,
  GUIDELINES,
  holdersOf,
  mergedPeriods,
  numbersText,
  spansOf,
  TERRITORIES,
} from './guideline-editions'

const territory = (slug: string) => TERRITORIES.find((candidate) => candidate.slug === slug)!

describe('what the page says about each territory', () => {
  test('every one has a shape, an English name and a section', () => {
    const slugs = TERRITORIES.map((candidate) => candidate.slug)
    expect(Object.keys(shapes.territories).sort()).toEqual([...slugs].sort())
    expect(Object.keys(copy.en.names).sort()).toEqual([...slugs].sort())
    expect(Object.keys(copy.de.names).sort()).toEqual([...slugs].sort())
  })

  test('guidelines 1 to 5 always share one edition, so one map stands for them', () => {
    const mixed = TERRITORIES.filter((candidate) => {
      const group = editionGroups(candidate, CHECKED_ON).find((found) => found.guidelines.includes(FAMILY_GUIDELINE))!
      return group.guidelines.filter((key) => key !== ENERGY_GUIDELINE).length !== GUIDELINES.length - 1
    })
    expect(mixed.map((candidate) => candidate.name)).toEqual([])
  })

  test('its spans follow each other without a gap', () => {
    for (const candidate of TERRITORIES) {
      const spans = spansOf(candidate)
      expect(spans.at(-1)!.to).toBeNull()
      expect(spans.slice(0, -1).map((span) => span.to)).toEqual(spans.slice(1).map((span) => span.from))
    }
  })
})

describe('a restated adoption', () => {
  test('keeps the date from which the edition applies', () => {
    const periods = mergedPeriods(territory('niederoesterreich'), FAMILY_GUIDELINE)
    expect(periods.at(-1)).toMatchObject({ edition: '2023-05', validFrom: '2025-03-20', validTo: null })
  })
})

describe('the answer on top', () => {
  test('names every territory once per guideline', () => {
    for (const guideline of [FAMILY_GUIDELINE, ENERGY_GUIDELINE]) {
      const named = holdersOf(guideline).flatMap((holder) => holder.territories.map((candidate) => candidate.slug))
      expect(named.sort()).toEqual(TERRITORIES.map((candidate) => candidate.slug).sort())
    }
  })

  test('has the editions a reader can check in the consolidated law on 22 December 2026', () => {
    const edition = (slug: string, guideline: string) => mergedPeriods(territory(slug), guideline).at(-1)!.edition
    expect(edition('wien', FAMILY_GUIDELINE)).toBe('2023-05')
    expect(edition('wien', ENERGY_GUIDELINE)).toBe('2025-09')
    expect(edition('salzburg', ENERGY_GUIDELINE)).toBe('2015-03')
    expect(edition('steiermark', FAMILY_GUIDELINE)).toBe('2019-04')
  })
})

describe('the wording', () => {
  test('a full run of numbers reads as a range', () => {
    const all = GUIDELINES.map((guideline) => guideline.key)
    expect(numbersText(all, 'bis')).toBe('1 bis 6')
    expect(numbersText(all.slice(0, -1), 'bis')).toBe('1 bis 5')
    expect(numbersText([ENERGY_GUIDELINE], 'bis')).toBe('6')
    expect(numbersText(['oib-rl-2', 'oib-rl-2-2'], 'bis')).toBe('2, 2.2')
  })

  test('an edition is a month and a year', () => {
    expect(editionText('2023-05', 'de')).toBe('Mai 2023')
    expect(editionText('2025-09', 'en')).toBe('September 2025')
  })
})
