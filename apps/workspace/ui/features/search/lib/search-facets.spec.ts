/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { SEARCH_FACET_DIMENSIONS, type SearchFacetDimension } from '@/lib/search/search-wire'
import { activeFilters, clearFilters, splitList } from './active-filters'
import { isFacetActive, toggleFacet } from './search-facets'
import { activeFilterCount, EMPTY_SEARCH_STATE, parseSearchParams, writeSearchParams, type SearchUrlState } from './search-url'

const PROJECT = '0b6f0c1e-3a55-4c0e-9a1d-7f2b5d0e1a01'

const DOCUMENT = 'd0000000-0000-4000-8000-000000000001'

const VALUE: Record<SearchFacetDimension, string> = {
  documentType: 'permit',
  tag: 'Brandschutz',
  project: PROJECT,
  partyRole: 'authority',
  municipality: 'Wien',
  cites: 'norm:ÖNORM B 1600',
  state: 'reading',
  fileType: 'pdf',
  uploader: 'user_01',
  changedFact: 'building_class',
}

describe('a facet click', () => {
  it.each(SEARCH_FACET_DIMENSIONS)('switches %s on, and off again', (dimension) => {
    const on = toggleFacet(EMPTY_SEARCH_STATE, dimension, VALUE[dimension])
    expect(isFacetActive(on, dimension, VALUE[dimension])).toBe(true)
    expect(isFacetActive(parseSearchParams(writeSearchParams(on)), dimension, VALUE[dimension])).toBe(true)
    const off = toggleFacet(on, dimension, VALUE[dimension])
    expect(isFacetActive(off, dimension, VALUE[dimension])).toBe(false)
    expect(off).toEqual(EMPTY_SEARCH_STATE)
  })

  it('adds to a list rather than replacing it', () => {
    const one = toggleFacet(EMPTY_SEARCH_STATE, 'documentType', 'permit')
    const two = toggleFacet(one, 'documentType', 'submission_drawing')
    expect(two.filters.documentTypes).toEqual(['permit', 'submission_drawing'])
    expect(toggleFacet(two, 'documentType', 'permit').filters.documentTypes).toEqual(['submission_drawing'])
  })

  it('narrows the office-wide page to the project, which is its scope', () => {
    const state = toggleFacet(EMPTY_SEARCH_STATE, 'project', PROJECT)
    expect(state.projectId).toBe(PROJECT)
    expect(state.filters).toEqual(EMPTY_SEARCH_STATE.filters)
  })

  it('leaves a party filtered by name alone when its role is clicked', () => {
    const named: SearchUrlState = { ...EMPTY_SEARCH_STATE, filters: { parties: [{ role: 'authority', name: 'MA 37' }] } }
    expect(isFacetActive(named, 'partyRole', 'authority')).toBe(false)
    const both = toggleFacet(named, 'partyRole', 'authority')
    expect(both.filters.parties).toEqual([{ role: 'authority', name: 'MA 37' }, { role: 'authority' }])
    expect(toggleFacet(both, 'partyRole', 'authority').filters.parties).toEqual([{ role: 'authority', name: 'MA 37' }])
  })
})

describe('the chips of the filters that are set', () => {
  const state: SearchUrlState = {
    ...EMPTY_SEARCH_STATE,
    text: 'EP',
    projectId: PROJECT,
    filters: { documentTypes: ['permit', 'site_plan'], currentOnly: true, planDate: { from: '2026-01-01' }, facts: [{ key: 'units', min: 10 }] },
  }

  it('lists one chip per value, and removing one leaves the rest', () => {
    const chips = activeFilters(state)
    expect(chips.map((chip) => chip.id)).toEqual([
      'project',
      'documentTypes:permit',
      'documentTypes:site_plan',
      'planDate',
      'facts:units::10:',
    ])
    const withoutPermit = chips[1].next
    expect(withoutPermit.filters.documentTypes).toEqual(['site_plan'])
    expect(withoutPermit.text).toBe('EP')
    expect(chips[0].next.projectId).toBeNull()
    expect(chips[4].next.filters.facts).toBeUndefined()
  })

  it('gives „Angaben geändert“ and each changed fact a chip of its own', () => {
    const changed: SearchUrlState = { ...EMPTY_SEARCH_STATE, filters: { currentOnly: true, factsChanged: true, changedFacts: ['building_class', 'units'] } }
    const chips = activeFilters(changed)
    expect(chips.map((chip) => chip.id)).toEqual(['factsChanged', 'changedFacts:building_class', 'changedFacts:units'])
    expect(chips[1].value).toEqual({ kind: 'factKey', key: 'building_class' })
    expect(chips[1].next.filters).toEqual({ currentOnly: true, factsChanged: true, changedFacts: ['units'] })
    expect(chips[0].next.filters).toEqual({ currentOnly: true, changedFacts: ['building_class', 'units'] })
  })

  it('names every filter a saved search can hold, and removes each on its own', () => {
    const held: SearchUrlState = {
      ...EMPTY_SEARCH_STATE,
      filters: {
        currentOnly: true,
        projectIds: [PROJECT],
        municipalities: ['Wien', 'Graz'],
        citedBy: DOCUMENT,
        citing: DOCUMENT,
        documentDate: { from: '2026-01-01' },
        photographed: { to: '2026-09-30' },
      },
      annotationFilters: { statuses: ['open', 'proposed'], kinds: ['defect'], assignedToMe: true, createdByMe: true },
    }
    const chips = activeFilters(held)
    expect(chips.map((chip) => chip.id)).toEqual([
      `projectIds:${PROJECT}`,
      'municipalities:Wien',
      'municipalities:Graz',
      'citedBy',
      'citing',
      'documentDate',
      'photographed',
      'annotationStatus:open',
      'annotationStatus:proposed',
      'annotationKind:defect',
      'assignedToMe',
      'createdByMe',
    ])
    expect(activeFilterCount(held)).toBe(chips.length)
    expect(activeFilters(chips[7].next).map((chip) => chip.id)).toEqual(chips.map((chip) => chip.id).filter((id) => id !== 'annotationStatus:open'))
    expect(activeFilters(clearFilters(held))).toEqual([])
  })

  it('clears every filter and keeps the words', () => {
    expect(clearFilters(state)).toEqual({ ...state, filters: { currentOnly: true }, projectId: null })
  })

  it('names several kinds in one chip, and one kind or the plan list not at all: those have their own control', () => {
    const several: SearchUrlState = { ...EMPTY_SEARCH_STATE, kinds: ['document', 'annotation', 'folder'] }
    const chips = activeFilters(several)
    expect(chips.map((chip) => chip.value)).toEqual([{ kind: 'kinds', kinds: ['document', 'annotation', 'folder'] }])
    expect(chips[0].next).toEqual(EMPTY_SEARCH_STATE)
    expect(activeFilterCount(several)).toBe(1)
    expect(clearFilters(several).kinds).toBeNull()

    const one: SearchUrlState = { ...EMPTY_SEARCH_STATE, kinds: ['folder'] }
    expect(activeFilters(one)).toEqual([])
    expect(activeFilterCount(one)).toBe(0)
    expect(clearFilters(one).kinds).toEqual(['folder'])
    expect(activeFilters({ ...several, view: 'register' })).toEqual([])
    expect(activeFilterCount({ ...several, view: 'register' })).toBe(0)
  })

  it('names older revisions once the list shows them, and removing the chip hides them again', () => {
    const chips = activeFilters({ ...EMPTY_SEARCH_STATE, filters: {} })
    expect(chips.map((chip) => chip.id)).toEqual(['olderRevisions'])
    expect(chips[0].next).toEqual(EMPTY_SEARCH_STATE)
  })

  it('splits a typed list', () => {
    expect(splitList(' C, D ,,C ')).toEqual(['C', 'D'])
  })
})
