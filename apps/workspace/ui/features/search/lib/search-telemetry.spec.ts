// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { SEARCH_FIXTURE_DOCUMENTS, SEARCH_FIXTURE_RESPONSE } from '@/app/dev/_fixtures/search'
import type { SearchResponse } from '@/lib/search/search-wire'
import {
  searchIssuedProperties,
  suggestionPickedProperties,
  type IssuedSearch,
} from './search-telemetry'

const WORDS = 'Fluchtweg GK 4'

describe('suggestionPickedProperties', () => {
  it('says which filter, the place taken and how much was typed, never the words or the value', () => {
    const properties = suggestionPickedProperties('party', 2, ' Lind ')
    expect(properties).toEqual({ dimension: 'party', rank: 2, prefix_chars: 4 })
    expect(JSON.stringify(properties)).not.toContain('Lind')
  })
})

const issued = (overrides: Partial<IssuedSearch> = {}): IssuedSearch => ({
  scope: {},
  body: { text: WORDS, kinds: ['document', 'annotation'], filters: { documentTypes: ['fire_safety_concept'], currentOnly: true, cites: [] } },
  response: SEARCH_FIXTURE_RESPONSE,
  durationMs: 123.4,
  serverTiming: { sqlMs: 40.2, contentMs: 70.7 },
  view: 'list',
  ...overrides,
})

describe('search_issued', () => {
  it('describes the question by its shape and the answer by counts, never the words or an id', () => {
    const properties = searchIssuedProperties('page', issued())
    const total = Object.values(SEARCH_FIXTURE_RESPONSE.sections).reduce((sum, section) => sum + (section?.total ?? 0), 0)
    const documents = SEARCH_FIXTURE_RESPONSE.sections.document?.hits ?? []
    expect(properties).toEqual({
      surface: 'page',
      session_source: 'ui',
      search_id: null,
      result_count: total,
      scope: 'office',
      has_text: true,
      text_tokens: 3,
      kinds: 'annotation,document',
      filter_dims: 'currentOnly,documentTypes',
      view: 'list',
      results_total: total,
      zero_results: total === 0,
      content_partial: SEARCH_FIXTURE_RESPONSE.contentPartial,
      building: SEARCH_FIXTURE_RESPONSE.building.length,
      syntax: '',
      similar_count: 0,
      page_matched_name: documents.filter((hit) => hit.matchedOn.includes('name')).length,
      page_matched_reading: documents.filter((hit) => hit.matchedOn.includes('reading')).length,
      page_matched_content: documents.filter((hit) => hit.matchedOn.includes('content')).length,
      page_similar_only: documents.filter((hit) => hit.matchedOn.join() === 'meaning').length,
      duration_ms: 123,
      sql_ms: 40,
      content_ms: 71,
    })
    const serialized = JSON.stringify(properties)
    expect(serialized).not.toContain('Fluchtweg')
    for (const hit of SEARCH_FIXTURE_DOCUMENTS) expect(serialized).not.toContain(hit.id)
  })

  it('names the syntax the search read by its kinds and counts the hits only similar in meaning, never a token', () => {
    const response: SearchResponse = {
      ...SEARCH_FIXTURE_RESPONSE,
      sections: { document: { hits: [], total: 9, totalIsLowerBound: false, nextCursor: null, similar: 6 } },
      understood: {
        parts: [
          { kind: 'fileType', token: '*.ifc', value: 'ifc' },
          { kind: 'exclude', token: '-Entwurf', value: 'Entwurf' },
          { kind: 'exclude', token: '-alt', value: 'alt' },
        ],
        terms: ['Grundriss'],
      },
    }
    const properties = searchIssuedProperties('palette', issued({ response }))
    expect(properties).toMatchObject({ syntax: 'exclude,fileType', similar_count: 6 })
    expect(JSON.stringify(properties)).not.toContain('Entwurf')
  })
})
