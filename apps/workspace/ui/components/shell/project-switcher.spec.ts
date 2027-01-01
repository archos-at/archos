/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { SHORTLIST_SLOTS, switchableProjects, switcherSections } from './project-list'

const projects = [
  { id: 'a', name: 'Seestadt', status: 'active' as const },
  { id: 'p', name: 'Semmering', status: 'paused' as const },
  { id: 'c', name: 'Grinzing', status: 'closed' as const },
  { id: 'x', name: 'Ohne Status' },
]

describe('switchableProjects', () => {
  it('leaves out the closed projects', () => {
    expect(switchableProjects(projects).map((project) => project.id)).toEqual(['a', 'p', 'x'])
  })

  it('keeps a closed project while it is the one open', () => {
    expect(switchableProjects(projects, 'c').map((project) => project.id)).toEqual(['a', 'p', 'c', 'x'])
  })
})

describe('switcherSections', () => {
  const many = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `p${index}`, name: `Project ${index}` }))
  const listed = (count: number): [number, number] => {
    const sections = switcherSections(many(count), undefined, [], '')
    return sections.kind === 'browse' ? [sections.shortlist.length, sections.rest.length] : [0, 0]
  }

  it('never hides a single project behind a row that takes as much room', () => {
    expect(listed(SHORTLIST_SLOTS)).toEqual([5, 0])
    expect(listed(SHORTLIST_SLOTS + 1)).toEqual([6, 0])
    expect(listed(SHORTLIST_SLOTS + 2)).toEqual([5, 2])
  })
})

describe('the search of the switcher', () => {
  const found = (query: string): string[] => {
    const sections = switcherSections(
      [
        { id: 'school', name: 'Volksschule', searchText: 'volksschule\nlindengasse 12, 1070 wien\nstadt wien' },
        { id: 'house', name: 'Wohnhaus Lindengasse', searchText: 'wohnhaus lindengasse\nfamilie müller' },
      ],
      undefined,
      [],
      query
    )
    return sections.kind === 'search' ? sections.matches.map(({ id }) => id) : []
  }

  it('takes the words in any order and an umlaut as it is typed', () => {
    expect(found('lindengasse wohnhaus')).toEqual(['house'])
    expect(found('mueller')).toEqual(['house'])
  })

  it('finds a project by its street, after the ones that are called so', () => {
    expect(found('lindengasse')).toEqual(['house', 'school'])
    expect(found('1070')).toEqual(['school'])
  })
})
