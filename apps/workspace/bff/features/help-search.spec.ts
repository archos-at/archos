import { describe, expect, it } from 'vitest'
import { findHelp } from './help-search'

const page = (title: string, summary: string, when: string[] = []) => ({ page: 'docs.bin' as const, title, summary, when, href: `/${title}` })
const PAGES = [
  page('Papierkorb', 'Gelöschte Pläne zurückholen.'),
  page('Pläne messen', 'Strecken und Flächen messen.', ['Ein Maß fehlt.']),
]
const found = (query: string) => findHelp(PAGES, query).map((each) => each.title)

describe('findHelp', () => {
  it('puts a page that names the word in its title first', () => {
    expect(found('Pläne')).toEqual(['Pläne messen', 'Papierkorb'])
  })

  it('wants every word, wherever on the page it stands', () => {
    expect(found('pläne maß')).toEqual(['Pläne messen'])
    expect(found('pläne heizung')).toEqual([])
  })

  it('reads past umlauts and ß typed without them', () => {
    expect(found('geloschte')).toEqual(['Papierkorb'])
    expect(found('mass')).toEqual(['Pläne messen'])
  })

  it('finds nothing for an empty query', () => {
    expect(found('  ')).toEqual([])
  })
})
