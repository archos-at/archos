import { describe, expect, it } from 'vitest'
import { askedLikeness, phrasesOf } from './asked-likeness'
import { BACKEND_OPERATIONS } from './backend-operations'
import { DOOR_OPERATIONS } from './catalog'
import { isMerged } from './operation'
import phrases from './search-phrases.json'
import asks from './search-asks.json'
import { variantKey } from './variants'

const LANGUAGES = ['en', 'de'] as const
const FEWEST_PHRASES = 3

const existing = [
  ...DOOR_OPERATIONS.flatMap((op) => (isMerged(op) ? Object.keys(op.variants).map((value) => variantKey(op.name, value)) : [op.name])),
  ...BACKEND_OPERATIONS.map((op) => op.name),
]
const searched = [asks.found, asks.persons, asks.code].flatMap((asked) => Object.keys(asked))

describe('the phrases people use for each operation', () => {
  it('has some for every operation a search can answer, in every language', () => {
    const said: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = phrases
    const short = searched.flatMap((value) => LANGUAGES.filter((lang) => (said[value]?.[lang]?.length ?? 0) < FEWEST_PHRASES).map((lang) => `${value} (${lang})`))
    expect(short).toEqual([])
  })

  it('has none for an operation that is gone', () => {
    expect(Object.keys(phrases).filter((value) => !existing.includes(value))).toEqual([])
  })

  it('says no phrase of two operations alike', () => {
    const owners = new Map<string, string[]>()
    for (const value of existing) for (const phrase of phrasesOf(value)) owners.set(phrase.toLowerCase(), [...(owners.get(phrase.toLowerCase()) ?? []), value])
    expect([...owners].filter(([, of]) => of.length > 1)).toEqual([])
  })
})

describe('how close an operation is to what was asked', () => {
  const MEMBERS = 'people-list#project-members'
  const TREE = 'files-browse'

  it('is closest where the question uses words close to a known phrase', () => {
    const asked = askedLikeness('who is on this project')
    expect(asked.closest([TREE, MEMBERS])).toBe(MEMBERS)
    expect(asked.nearest([MEMBERS])).toBeGreaterThan(asked.nearest([TREE]))
  })

  it('counts several near phrases more than one', () => {
    const asked = askedLikeness('who is on this project')
    expect(asked.of([MEMBERS])).toBeGreaterThan(asked.nearest([MEMBERS]))
  })

  it('names nothing for a question without words', () => {
    expect(askedLikeness('').closest(searched)).toBeUndefined()
    expect(askedLikeness('').nearest(searched)).toBe(0)
  })
})
