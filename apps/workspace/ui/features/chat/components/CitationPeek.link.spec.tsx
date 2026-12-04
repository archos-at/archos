import { render, screen } from '@/test-utils'
import { describe, expect, test, vi } from 'vitest'
import { buildCitationModel, type CitationRef } from '../lib/citations'
import type { CitationSource } from '../types'
import { CitationPeek } from './CitationPeek'

vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: (s: unknown) => unknown) => {
    const state = { projectId: null }
    return selector ? selector(state) : state
  }),
}))

const URL_OF_LAW = 'https://gazette.xa.example/code?Law=77'

const citationWith = (overrides: Partial<CitationSource>): CitationRef => {
  const [document] = buildCitationModel({
    citations: [
      {
        id: 'c-1',
        content: 'Building Act of Nordland, § 12',
        timestamp: new Date('2026-10-01T10:00:00Z'),
        citationKey: 'Building Act of Nordland, § 12',
        title: 'Building Act of Nordland',
        kind: 'building_law',
        isCited: true,
        ...overrides,
      },
    ],
  })
  return { document: document!, locus: document!.loci[0] }
}

describe('the peek’s external link', () => {
  test('names the legal database its record names', () => {
    render(<CitationPeek citation={citationWith({ line: { site_name: 'Gazette' } })} url={URL_OF_LAW} />)
    expect(screen.getByRole('link', { name: 'Open in Gazette' })).toHaveAttribute('href', URL_OF_LAW)
  })

  test('names the host where no record names the site', () => {
    render(<CitationPeek citation={citationWith({})} url={URL_OF_LAW} />)
    expect(screen.getByRole('link', { name: 'Open on gazette.xa.example' })).toHaveAttribute('href', URL_OF_LAW)
  })
})
