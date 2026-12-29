import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@/test-utils'
import type { FacetCount } from '@/lib/search/search-wire'
import { EMPTY_SEARCH_STATE, type SearchUrlState } from '../lib/search-url'
import { SearchFacetRail } from './search-facet-rail'

const types = (counts: Record<string, number>): { fileType: FacetCount[] } => ({
  fileType: Object.entries(counts).map(([value, count]) => ({ value, label: null, count })),
})
const rail = (state: Partial<SearchUrlState>, facets: { fileType: FacetCount[] }) => (
  <SearchFacetRail state={{ ...EMPTY_SEARCH_STATE, ...state }} facets={facets} onToggle={vi.fn()} showProjects />
)
const listed = (): string[] =>
  within(screen.getByTestId('search-facet-fileType'))
    .getAllByRole('button', { pressed: undefined })
    .flatMap((option) => option.getAttribute('data-testid')?.match(/^search-facet-fileType-(?!toggle|find)(.+)$/)?.[1] ?? [])
const ticked = (...fileTypes: string[]): Partial<SearchUrlState> => ({ filters: { ...EMPTY_SEARCH_STATE.filters, fileTypes } })

describe('the values of a filter while a person chooses among them', () => {
  it('stand where they stood when one is ticked and the counts change', () => {
    const { rerender } = render(rail({}, types({ pdf: 9, md: 5, ifc: 1 })))
    expect(listed()).toEqual(['pdf', 'md', 'ifc'])

    rerender(rail(ticked('ifc'), types({ pdf: 9, md: 5, ifc: 1 })))
    expect(listed()).toEqual(['pdf', 'md', 'ifc'])

    rerender(rail(ticked('ifc'), types({ ifc: 4, md: 3, pdf: 2, docx: 1 })))
    expect(listed()).toEqual(['pdf', 'md', 'ifc', 'docx'])
  })

  it('stay on offer without a number when the answer no longer counts them, so a second one can be ticked', () => {
    const { rerender } = render(rail({}, types({ pdf: 9, md: 5 })))
    rerender(rail(ticked('md'), types({ md: 5 })))
    expect(listed()).toEqual(['pdf', 'md'])
    expect(screen.getByTestId('search-facet-fileType-pdf')).toHaveTextContent(/^PDF$/i)

    rerender(rail(ticked('md', 'pdf'), types({ pdf: 9, md: 5 })))
    expect(screen.getByTestId('search-facet-fileType-pdf')).toHaveTextContent(/^PDF9$/i)
  })

  it('come in a new order with the answer to a new question', () => {
    const answered = types({ pdf: 9, md: 5 })
    const { rerender } = render(rail({ text: 'roof' }, answered))
    rerender(rail({ text: 'stairs' }, answered))
    expect(listed()).toEqual(['pdf', 'md'])
    rerender(rail({ text: 'stairs' }, types({ md: 12, pdf: 2 })))
    expect(listed()).toEqual(['md', 'pdf'])
  })

  it('show their new numbers in place, since the person typed and pressed nothing on them', () => {
    const { rerender, container } = render(rail({ text: 'roof' }, types({ pdf: 9 })))
    rerender(rail({ text: 'roof tile' }, types({ pdf: 4 })))
    expect(screen.getByTestId('search-facet-fileType-pdf')).toHaveTextContent(/^PDF4$/i)
    expect(container.querySelector('.animate-text-lands')).toBeNull()
  })

  it('show one that is ticked from the start first, and never hide one that is ticked behind “show all”', () => {
    const many = types({ a: 9, b: 8, c: 7, d: 6, e: 5, f: 4, g: 3, h: 2 })
    const { rerender } = render(rail(ticked('h'), many))
    expect(listed()[0]).toBe('h')

    rerender(rail(ticked('h', 'f', 'g'), many))
    expect(listed()).toEqual(['h', 'a', 'b', 'c', 'd', 'e', 'f', 'g'])
  })
})
