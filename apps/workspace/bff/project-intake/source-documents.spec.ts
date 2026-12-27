// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { FOUND_IN, foundInKinds } from '@/lib/project-profile/intake-options'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { AT_SETUP_RECORDS } from './at-setup.fixtures'
import { computeNeeds } from './needs'
import { parityCases } from './setup-parity.fixtures'
import {
  documentHolds,
  unreadableReason,
  unreadableSourcesOf,
  withUnreadableSources,
  type ReadingOutcome,
} from './source-documents'
import { SOURCE_DOCUMENT_KINDS, type Need } from './types'

const outcome = (fileName: string, extra: Partial<ReadingOutcome> = {}): ReadingOutcome => ({
  fileName,
  status: 'completed',
  documentType: null,
  tags: [],
  pagesNotRead: null,
  ...extra,
})

const need = (key: string, extra: Partial<Need> = {}): Need => ({
  key,
  baseKey: key.split('@')[0],
  buildingId: null,
  label: key,
  type: 'number',
  foundIn: [],
  decisive: true,
  state: 'open',
  ...extra,
})

describe('the document a value is usually found in', () => {
  it('names one kind for every document the intake definition says a value is found in', () => {
    expect([...SOURCE_DOCUMENT_KINDS].sort()).toEqual(Object.keys(FOUND_IN).sort())
  })

  it('turns the definition’s foundIn into kinds, in order, and skips a document it does not know', () => {
    expect(foundInKinds([FOUND_IN.section, FOUND_IN.elevation, 'Notizzettel', FOUND_IN.section])).toEqual([
      'section',
      'elevation',
    ])
  })
})

describe('the documents a need of a real profile is found in', async () => {
  const cases = await parityCases()
  const needsOf = (placement: string) =>
    cases
      .filter((parityCase) => parityCase.placement === placement)
      .flatMap(({ profile, mode }) =>
        computeNeeds(profile, projectIntakeDefinitionV1, { mode, dismissed: [], records: AT_SETUP_RECORDS })
      )

  it.each(['austria', 'unplaced', 'abroad', 'contradictory'])(
    'are the kinds of its own foundIn, on every need of a project %s',
    (placement) => {
      const needs = needsOf(placement)
      expect(needs.length).toBeGreaterThan(0)
      expect(needs.filter((found) => found.foundIn.length > 0).length).toBeGreaterThan(0)
      for (const found of needs) expect([found.key, found.sourceDocuments]).toEqual([found.key, foundInKinds(found.foundIn)])
    }
  )
})

describe('a document that could not be read', () => {
  it('is unreadable when its reading failed, or when pages of it were not read', () => {
    expect(unreadableReason(outcome('a.pdf', { status: 'failed' }))).toBe('failed')
    expect(unreadableReason(outcome('a.pdf', { pagesNotRead: 3 }))).toBe('partial')
    expect(unreadableReason(outcome('a.pdf', { pagesNotRead: 0 }))).toBeNull()
    expect(unreadableReason(outcome('a.pdf', { status: 'processing' }))).toBeNull()
  })

  it('holds a kind by its reading’s type or tag, else by the words of its name', () => {
    expect(documentHolds('section', outcome('x.pdf', { tags: ['Schnitt'] }))).toBe(true)
    expect(documentHolds('permit', outcome('x.pdf', { documentType: 'permit' }))).toBe(true)
    expect(documentHolds('section', outcome('Plan_Schnitt_A.pdf', { status: 'failed' }))).toBe(true)
    expect(documentHolds('zoning', outcome('Flächenwidmung-2024.pdf'))).toBe(true)
    expect(documentHolds('floorLayout', outcome('EG_floor-plan.pdf'))).toBe(true)
    expect(documentHolds('section', outcome('Grundriss_EG.pdf'))).toBe(false)
  })

  it('goes by the name only for a file its reading said nothing about', () => {
    expect(documentHolds('section', outcome('Lageplan_Schnitt.pdf', { documentType: 'site_plan', pagesNotRead: 2 }))).toBe(false)
    expect(documentHolds('siteLayout', outcome('Lageplan_Schnitt.pdf', { documentType: 'site_plan', pagesNotRead: 2 }))).toBe(true)
    expect(documentHolds('section', outcome('Schnitt_A.pdf', { tags: ['Grundriss'] }))).toBe(false)
  })

  it('goes by the name for a kind no reading type names, and for a reading typed only as other', () => {
    const extract = outcome('Grundbuchauszug.pdf', { documentType: 'other', pagesNotRead: 1 })
    expect(documentHolds('landRegister', extract)).toBe(true)
    expect(documentHolds('landRegister', { ...extract, documentType: 'expert_report', tags: ['Gutachten'] })).toBe(true)
    expect(documentHolds('section', outcome('Schnitt_A.pdf', { documentType: 'other' }))).toBe(true)
    expect(unreadableSourcesOf(['landRegister'], [extract])).toEqual([{ fileName: 'Grundbuchauszug.pdf', reason: 'partial' }])
  })

  it('matches a name at the start of a word, so a compound still counts and a word inside another does not', () => {
    expect(documentHolds('floorLayout', outcome('Grundrissplan_OG.pdf', { status: 'failed' }))).toBe(true)
    expect(documentHolds('section', outcome('Lageplan_Ausschnitt.pdf', { status: 'failed' }))).toBe(false)
    expect(documentHolds('section', outcome('road-intersection.pdf', { status: 'failed' }))).toBe(false)
  })

  it('names the failed files first, then those read in part, at most three', () => {
    const documents = [
      outcome('Schnitt_B.pdf', { pagesNotRead: 2 }),
      outcome('Schnitt_A.pdf', { status: 'failed' }),
      outcome('Schnitt_C.pdf', { pagesNotRead: 1 }),
      outcome('Schnitt_D.pdf', { pagesNotRead: 1 }),
      outcome('Schnitt_E.pdf'),
    ]
    expect(unreadableSourcesOf(['section'], documents)).toEqual([
      { fileName: 'Schnitt_A.pdf', reason: 'failed' },
      { fileName: 'Schnitt_B.pdf', reason: 'partial' },
      { fileName: 'Schnitt_C.pdf', reason: 'partial' },
    ])
  })

  it('is named only on an open question whose documents it would be', () => {
    const documents = [outcome('Plan_Schnitt_A.pdf', { status: 'failed' }), outcome('Baubeschreibung.pdf')]
    const [storeys, confirmed, area] = withUnreadableSources(
      [
        need('storeys_above_ground@bldg1', { sourceDocuments: ['section', 'elevation'] }),
        need('escape_level@bldg1', { sourceDocuments: ['section'], state: 'confirmed' }),
        need('plot_area', { sourceDocuments: ['landRegister'] }),
      ],
      documents
    )
    expect(storeys.unreadable).toEqual([{ fileName: 'Plan_Schnitt_A.pdf', reason: 'failed' }])
    expect(confirmed.unreadable).toBeUndefined()
    expect(area.unreadable).toBeUndefined()
  })
})
