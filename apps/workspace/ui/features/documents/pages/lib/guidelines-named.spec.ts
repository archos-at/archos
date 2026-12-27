import { describe, expect, it } from 'vitest'
import { guidelinesNamed } from './guidelines-named'

const FILES = [
  { fileName: 'rl-2.pdf', state: 'indexed', displayTitle: 'Richtlinie 2 Brandschutz, Ausgabe 2023' },
  { fileName: 'rl-2.1.pdf', state: 'indexed', displayTitle: 'Richtlinie 2.1 Brandschutz bei Betriebsbauten, Ausgabe 2023' },
  { fileName: 'rl-4.pdf', state: 'indexed', displayTitle: 'Richtlinie 4 Nutzungssicherheit und Barrierefreiheit' },
  { fileName: 'alt.pdf', state: 'removed', displayTitle: 'Richtlinie 2 Brandschutz, Ausgabe 2019' },
  { fileName: 'ohne-titel.pdf', state: 'indexed', displayTitle: null },
]

const named = (query: string, limit = 5): string[] => guidelinesNamed(FILES, query, limit).map(({ fileName }) => fileName)

describe('guidelinesNamed', () => {
  it('takes the starts of words in any order, the shortest name first', () => {
    expect(named('brand richt')).toEqual(['rl-2.pdf', 'rl-2.1.pdf'])
    expect(named('richtlinie 4')).toEqual(['rl-4.pdf'])
  })

  it('finds a file without a title by its file name, and no removed one', () => {
    expect(named('ohne')).toEqual(['ohne-titel.pdf'])
    expect(named('2019')).toEqual([])
  })

  it('offers nothing before a word is typed, and no more than asked for', () => {
    expect(named('  ')).toEqual([])
    expect(named('richtlinie', 2)).toHaveLength(2)
  })
})
