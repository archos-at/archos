/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { Dossier } from '@/lib/documents/dossier'
import type { DocumentMetadata } from '@/lib/documents/reconcile-status'
import { factChanges, factNumber, factToken, foldFactValue, hasReading, referenceToken, toSearchFacets } from './facets'

const subject = { documentId: '00000000-0000-4000-8000-000000000001', organizationId: 'org_1', superseded: false }

const dossier = (overrides: Partial<Dossier> = {}): Dossier => ({
  documentType: 'submission_drawing',
  title: 'Grundriss Erdgeschoss',
  summary: 'Einreichplan des Erdgeschosses.',
  parties: [{ role: 'architect', name: 'Atelier Lindner ZT GmbH' }],
  dates: [{ kind: 'plan_date', date: '2025-03-12' }],
  place: { address: 'Hubergasse 14', municipality: 'Wien', state: 'Wien' },
  facts: [
    { key: 'building_class', value: 'Gebäudeklasse IV', unit: null, page: 1, quote: null },
    { key: 'floor_area_ratio', value: '1,25', unit: null, page: 2, quote: null },
    { key: 'use', value: 'Wohnen', unit: null, page: 1, quote: null },
  ],
  ...overrides,
})

const reading = (overrides: Partial<DocumentMetadata> = {}): DocumentMetadata => ({
  summary: 'Kurz.',
  pageCount: 4,
  tags: ['plan', 'plan'],
  topics: ['Fluchtweg'],
  dossier: dossier(),
  docReferences: [
    { kind: 'norm', key: 'önorm b 1600', label: 'ÖNORM B 1600', pages: [3] },
    { kind: 'plan', key: 'ep-05', label: 'EP-05', pages: [1] },
  ],
  revisionFacts: { documentNumber: 'EP 03', revision: 'C', revisionDate: '2025-03-14', scale: '1:100' },
  coverage: { pages: 4, text: 2, transcribed: 0, drawings: 2, drawingsRead: 1, notRead: 1, reasons: { render_cap: 1 } },
  ...overrides,
})

describe('the payload tokens', () => {
  it('writes a reference as the Qdrant payload does: kind:key, lower case', () => {
    expect(referenceToken('norm', 'ÖNORM B 1600')).toBe('norm:önorm b 1600')
  })

  it('folds a Gebäudeklasse written in words or Roman numerals to its number', () => {
    expect(foldFactValue('building_class', 'GK 4')).toBe('4')
    expect(foldFactValue('building_class', 'Gebäudeklasse IV')).toBe('4')
    expect(factToken('building_class', '4')).toBe('building_class=4')
  })

  it('folds case, spaces and the decimal comma for every other fact', () => {
    expect(factToken('room_height', ' 2,60 ')).toBe('room_height=2.60')
    expect(factNumber('room_height', '2,60')).toBe(2.6)
    expect(factNumber('use', 'Wohnen')).toBeNull()
  })

  it.each([
    ['1.250,50', 1250.5],
    ['1.250', 1250],
    ['1 250', 1250],
    ['1\u202f250.5 m²', 1250.5],
    ['12.345.678', 12345678],
    ['1250,5', 1250.5],
    ['1.25', 1.25],
    ['1.250.50', 1.25],
  ])('reads %s as %s, whatever groups the thousands', (written, number) => {
    expect(factNumber('gross_floor_area', written)).toBe(number)
  })

  it('finds a figure written with a separator by the figure without one', () => {
    expect(factToken('gross_floor_area', '1.250')).toBe(factToken('gross_floor_area', '1250'))
    expect(factToken('gross_floor_area', '1.250,50')).toBe(factToken('gross_floor_area', '1 250,50'))
  })
})

describe('toSearchFacets', () => {
  it('projects the dossier, the Plankopf and the coverage into one row', () => {
    const row = toSearchFacets(subject, reading())
    expect(row).toMatchObject({
      documentType: 'submission_drawing',
      tags: ['plan'],
      title: 'Grundriss Erdgeschoss',
      summary: 'Einreichplan des Erdgeschosses.',
      partyRoles: ['architect'],
      municipality: 'Wien',
      factTokens: ['building_class=4', 'floor_area_ratio=1.25', 'use=wohnen'],
      factNumbers: { building_class: 4, floor_area_ratio: 1.25 },
      referenceTokens: ['norm:önorm b 1600', 'plan:ep-05'],
      referenceLabels: { 'norm:önorm b 1600': 'ÖNORM B 1600', 'plan:ep-05': 'EP-05' },
      planNumber: 'EP 03',
      planNumberKey: 'ep03',
      planIndex: 'C',
      planDate: '2025-03-14',
      scale: '1:100',
      documentDate: '2025-03-12',
      pageCount: 4,
      pagesNotRead: 1,
      superseded: false,
    })
    expect(row?.searchText).toContain('Atelier Lindner ZT GmbH')
    expect(row?.searchText).toContain('ÖNORM B 1600')
  })

  it('returns null for a listing that said nothing of the reading, so a stored row is not blanked', () => {
    expect(toSearchFacets(subject, null)).toBeNull()
    expect(toSearchFacets(subject, { chunkCount: 12, contentTypes: ['text'] })).toBeNull()
    expect(hasReading({ summary: 'x' })).toBe(true)
  })

  it('gives the same fingerprint for the same reading and another for a changed one', () => {
    const first = toSearchFacets(subject, reading())
    const again = toSearchFacets(subject, reading())
    const changed = toSearchFacets({ ...subject, superseded: true }, reading())
    expect(first?.fingerprint).toBe(again?.fingerprint)
    expect(changed?.fingerprint).not.toBe(first?.fingerprint)
  })

  it('reads an EXIF capture time and drops one it cannot read', () => {
    const photo = toSearchFacets(subject, reading({ capture: { capturedAt: '2026:09:14 10:31:00', camera: 'iPhone 15' } }))
    expect(photo?.capturedAt?.toISOString().slice(0, 10)).toBe('2026-09-14')
    expect(photo?.camera).toBe('iPhone 15')
    expect(toSearchFacets(subject, reading({ capture: { capturedAt: 'gestern' } }))?.capturedAt).toBeNull()
  })

  it('projects what a new Fassung changed against the one it replaced, and re-fingerprints when it does', () => {
    const replacedFacts = [
      { key: 'building_class' as const, value: 'GK 4', unit: null, page: 1, quote: null },
      { key: 'floor_area_ratio' as const, value: '1.10', unit: null, page: 3, quote: null },
      { key: 'room_height' as const, value: '2,60', unit: 'm', page: 5, quote: null },
    ]
    const row = toSearchFacets({ ...subject, replacedFacts }, reading())
    expect(row?.changedFacts).toEqual([
      { key: 'floor_area_ratio', before: '1.10', after: '1,25', page: 2 },
      { key: 'use', before: null, after: 'Wohnen', page: 1 },
      { key: 'room_height', before: '2,60 m', after: null, page: null },
    ])
    expect(row?.changedFactKeys).toEqual(['floor_area_ratio', 'use', 'room_height'])
    expect(row?.fingerprint).not.toBe(toSearchFacets(subject, reading())?.fingerprint)
  })

  it('names no change where one of the two readings states no fact at all', () => {
    const facts = dossier().facts
    expect(factChanges([], facts)).toEqual([])
    expect(factChanges(facts, [])).toEqual([])
  })

  it('takes the first statement of a key, and a unit only one reading names for no change', () => {
    const area = (value: string, unit: string | null) => ({ key: 'gross_floor_area' as const, value, unit, page: 1, quote: null })
    expect(factChanges([area('1.240', 'm²'), area('900', 'm²')], [area('1240', null)])).toEqual([])
    expect(factChanges([area('1.240', 'm²')], [area('1.240', 'ha')])).toEqual([{ key: 'gross_floor_area', before: '1.240 m²', after: '1.240 ha', page: 1 }])
  })

  it('falls back to the Plankopf date when the dossier names none', () => {
    const row = toSearchFacets(subject, reading({ dossier: dossier({ dates: [] }) }))
    expect(row?.documentDate).toBe('2025-03-14')
  })
})
