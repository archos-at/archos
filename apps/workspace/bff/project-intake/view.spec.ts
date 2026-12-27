// @vitest-environment node
// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
import { describe, expect, it } from 'vitest'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import type { ProjectProfile } from '@/lib/project-profile/types'
import type { ProjectIntakeRow } from '@/lib/db/schema/project-intakes'
import { MAX_DISPLAY_LENGTH, suggestionGroupSchema, type Need } from './types'
import { buildIntakeView, readingDocumentProgress, readingSite } from './view'
import { AT_SETUP_RECORDS } from './at-setup.fixtures'

const NOW = '2026-10-14T09:00:00.000Z'
const PROJECT = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const DOCUMENT = { kind: 'document' as const, fileName: 'Einreichplan.pdf', page: 2, quote: 'Wohngebäude' }

const row = {
  id: 'intake-1',
  organizationId: 'org_1',
  projectId: PROJECT,
  createdBy: 'u',
  mode: 'active',
  description: null,
  location: null,
  closing: null,
  status: 'ready',
  jobId: 'intake-job-1',
  requestedBy: 'u',
  traceId: null,
  rerunRequested: false,
  documentsRead: [{ documentId: '0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c', contentHash: 'sha256:a' }],
  dismissed: [],
  readingFiles: [],
  proposedBuildings: [],
  setupStep: null,
  counts: null,
  summary: 'Gelesen.',
  startedAt: new Date(NOW),
  finishedAt: new Date(NOW),
  completedAt: null,
  completedBy: null,
  createdAt: new Date(NOW),
  updatedAt: new Date(NOW),
} satisfies ProjectIntakeRow

const profile: ProjectProfile = {
  facts: {
    federal_state: {
      value: 'vienna',
      confidence: 'confirmed',
      source: 'onboarding',
      updatedAt: NOW,
      alternatives: [{ value: 'lower_austria', evidence: [DOCUMENT], recordedAt: NOW }],
    },
    nicht_im_assistenten: { value: 'x', confidence: 'confirmed', source: 'admin_edit', updatedAt: NOW },
  },
  goals: {},
  unknowns: [],
  assumptions: {
    'building_type@bldg1': { value: 'building', status: 'unconfirmed', reason: 'r', source: 'agent_suggested', updatedAt: NOW, evidence: [DOCUMENT] },
    'building_class@bldg1': { value: 3, status: 'unconfirmed', reason: 'r', source: 'agent_suggested', updatedAt: NOW },
  },
}

const need = (key: string, decisive: boolean, state: Need['state'] = 'open'): Need => ({
  key,
  baseKey: key.split('@')[0],
  buildingId: 'bldg1',
  label: key,
  type: 'number_tri',
  foundIn: [],
  decisive,
  state,
})

const input = () => ({
  row,
  profile,
  definition: projectIntakeDefinitionV1,
  needs: [need('escape_level_m@bldg1', true), need('gfa_above_ground@bldg1', false), need('building_type@bldg1', true, 'suggested')],
  unreadDocuments: 3,
  canDecide: true,
  canComplete: false,
  records: AT_SETUP_RECORDS,
})

const view = () => buildIntakeView(input())

describe('buildIntakeView', () => {
  it('groups every value by its module, labelled and displayed as the wizard does', () => {
    const { groups } = view()
    const projectBasis = groups.find((group) => group.title === 'Projektbasis')
    const buildings = groups.find((group) => group.title === 'Bauwerke')

    expect(projectBasis?.items).toEqual([
      expect.objectContaining({ key: 'federal_state', value: 'vienna', display: 'Wien', state: 'contested', buildingId: null }),
    ])
    expect(buildings?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'building_type@bldg1',
          baseKey: 'building_type',
          buildingId: 'bldg1',
          label: 'Bauwerkstyp',
          display: 'Gebäude',
          state: 'suggested',
          evidence: [DOCUMENT],
          decisive: true,
        }),
      ])
    )
    expect(JSON.stringify(groups)).not.toContain('nicht_im_assistenten')
  })

  it('shows a long answer cut, within what the view may carry, and keeps the value whole', () => {
    const value = 'Ein Zubau zum Bestand. '.repeat(60)
    const fact = { value, confidence: 'confirmed' as const, source: 'onboarding' as const, updatedAt: NOW }
    const { groups } = buildIntakeView({ ...input(), profile: { ...profile, facts: { context_description: fact } } })
    const item = groups.flatMap((group) => group.items).find((entry) => entry.key === 'context_description')

    expect(item?.value).toBe(value)
    expect(item?.display).toMatch(/^Ein Zubau.*…$/)
    expect(item?.display).toHaveLength(MAX_DISPLAY_LENGTH)
    expect(groups.map((group) => suggestionGroupSchema.safeParse(group).success)).not.toContain(false)
  })

  it('says who confirmed a value: the reader, a colleague by name, or nobody known', () => {
    const confirmedBy = (userId?: string) => {
      const evidence = userId ? [{ kind: 'person' as const, userId, at: NOW }, DOCUMENT] : [DOCUMENT]
      const fact = { value: 'construction', confidence: 'confirmed' as const, source: 'user_confirmed' as const, updatedAt: NOW, evidence }
      const reader = { userId: 'user_me', names: new Map([['user_mia', { name: 'Mia Huber' }]]) }
      const { groups } = buildIntakeView({ ...input(), reader, profile: { ...profile, facts: { project_phase: fact } } })
      return groups.flatMap((group) => group.items).find((item) => item.key === 'project_phase')?.confirmedBy
    }
    expect(confirmedBy('user_me')).toEqual({ you: true, name: null })
    expect(confirmedBy('user_mia')).toEqual({ you: false, name: 'Mia Huber' })
    expect(confirmedBy('user_gone')).toEqual({ you: false, name: null })
    expect(confirmedBy()).toBeUndefined()
  })

  it('shows the derived class only in the derivations, never again in its module', () => {
    const result = view()
    expect(result.groups.flatMap((group) => group.items).map((item) => item.key)).not.toContain('building_class@bldg1')
    expect(result.derivations.map((derivation) => derivation.buildingId)).toEqual(['bldg1'])
    expect(result.derivations[0]?.suggestion).toMatchObject({ key: 'building_class@bldg1', state: 'suggested' })
  })

  it('still lists a contested derived class among the contradictions', () => {
    const contested: ProjectProfile = {
      ...profile,
      facts: {
        ...profile.facts,
        'building_class@bldg1': {
          value: 2,
          confidence: 'confirmed',
          source: 'user_confirmed',
          updatedAt: NOW,
          alternatives: [{ value: 3, evidence: [DOCUMENT], recordedAt: NOW }],
        },
      },
    }
    const result = buildIntakeView({ ...input(), profile: contested })
    expect(result.contradictions).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: 'building_class@bldg1', display: 'GK 2', state: 'contested' })])
    )
    expect(result.counts.contradictions).toBe(2)
    expect(result.groups.flatMap((group) => group.items).map((item) => item.key)).not.toContain('building_class@bldg1')
  })

  it('asks only the decisive OPEN needs: a suggested or confirmed one is no question', () => {
    const result = buildIntakeView({
      ...input(),
      needs: [need('escape_level_m@bldg1', true), need('building_type@bldg1', true, 'suggested'), need('storeys_above_ground@bldg1', false, 'confirmed')],
    })
    expect(result.questions.map((question) => question.key)).toEqual(['escape_level_m@bldg1'])
    expect(result.counts.decisiveOpen).toBe(1)
  })

  it('lists contradictions first, the decisive open needs as questions, and counts', () => {
    const result = view()
    expect(result.contradictions.map((item) => item.key)).toEqual(['federal_state'])
    expect(result.questions.map((question) => question.key)).toEqual(['escape_level_m@bldg1'])
    expect(result.counts).toEqual({ documentsRead: 1, unreadDocuments: 3, suggested: 2, contradictions: 1, decisiveOpen: 1, filedUnread: 0 })
    expect(result).toMatchObject({ status: 'ready', summary: 'Gelesen.', readingFinishedAt: NOW, canDecide: true, canComplete: false })
  })

  it('carries the location register for step 4: the Bundesland it read and the documents it asks for', () => {
    const result = buildIntakeView({
      ...input(),
      needs: [{ ...need('plot_register_number', false), buildingId: null }],
    })
    expect(result.locationRegister).toMatchObject({ federalState: 'vienna', municipality: 'Wien', questions: [] })
    expect(result.locationRegister?.documentRequests[0]).toMatchObject({
      determinant: 'plot',
      document: 'Grundbuchauszug',
      satisfied: false,
      needs: [expect.objectContaining({ key: 'plot_register_number' })],
    })
  })

  it('shows each Bauwerk’s class with what it read and what it lacks', () => {
    const [derivation] = view().derivations
    expect(derivation).toMatchObject({ buildingId: 'bldg1', rule: 'building_class', value: null })
    expect(derivation.inputs).toEqual([{ key: 'building_type@bldg1', value: 'building', suggested: true }])
    expect(derivation.missing.length).toBeGreaterThan(0)
  })

  it('carries the law the service read, and derives no list of its own (ADR-0175)', () => {
    expect(buildIntakeView(input())).not.toHaveProperty('applicableLaw')
    expect(buildIntakeView(input())).not.toHaveProperty('applicableStandards')
    const law = { gate: 'core' as const, uses: [{ workId: 'work:x', editionId: null, role: 'binding' as const, qualifier: null, title: 'X', designation: 'X', editionLabel: null, applicability: null, sourceUrl: null }], factLabels: {} }
    expect(buildIntakeView({ ...input(), applicableLaw: law }).applicableLaw).toEqual(law)
  })
})

describe('step 3, Erfassung: the reading’s live milestones', () => {
  const doc = (documentId: string, fileName: string) => ({ documentId, fileName })
  const A = doc('a', 'Einreichplan.pdf')
  const B = doc('b', 'Baubeschreibung.pdf')
  const C = doc('c', 'Schnitt.pdf')

  it('counts the opened documents against what the reading has before it, while it runs', () => {
    expect(readingDocumentProgress(['Einreichplan.pdf'], [A, B, C], [A, B, C])).toEqual({
      documentsOpened: 1,
      documentsTotal: 3,
    })
  })

  it('keeps the count after the finish, when the opened ones are read and only the rest is unread', () => {
    expect(readingDocumentProgress(['Einreichplan.pdf', 'Baubeschreibung.pdf'], [A, B, C], [C])).toEqual({
      documentsOpened: 2,
      documentsTotal: 3,
    })
  })

  it('counts a document read before on both sides, and a name no readable document has on neither', () => {
    expect(readingDocumentProgress(['Einreichplan.pdf', 'Gelöscht.pdf'], [A, B], [B])).toEqual({
      documentsOpened: 1,
      documentsTotal: 2,
    })
  })

  const empty: ProjectProfile = { facts: {}, goals: {}, unknowns: [], assumptions: {} }
  const location = {
    label: 'Lacknergasse 12, 1170 Wien',
    lat: 48.2,
    lon: 16.3,
    country: 'at' as const,
    federalState: 'vienna',
    state: 'Wien',
    municipality: 'Wien',
    postcode: '1170',
    kind: 'address' as const,
  }

  it('says the site came from the address search when the confirmed Bundesland is the geocoder’s', () => {
    const profile: ProjectProfile = {
      ...empty,
      facts: {
        federal_state: { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
        site_address: { value: location.label, confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
      },
    }
    expect(readingSite({ ...row, location }, profile, projectIntakeDefinitionV1)).toEqual({
      federalState: 'Wien',
      municipality: 'Wien',
      address: 'Lacknergasse 12, 1170 Wien',
      source: 'geocoder',
      confirmed: true,
    })
  })

  it('says a reading found it, unconfirmed, when only a document suggests the Bundesland', () => {
    const profile: ProjectProfile = {
      ...empty,
      assumptions: {
        federal_state: {
          value: 'lower_austria',
          status: 'unconfirmed',
          reason: 'r',
          source: 'agent_suggested',
          updatedAt: NOW,
          evidence: [DOCUMENT],
        },
      },
    }
    expect(readingSite(row, profile, projectIntakeDefinitionV1)).toMatchObject({
      federalState: 'Niederösterreich',
      municipality: null,
      address: null,
      source: 'document',
      confirmed: false,
    })
  })

  it('has no source while no Bundesland is known, and keeps the typed address', () => {
    const profile: ProjectProfile = {
      ...empty,
      facts: {
        site_address: { value: 'Hauptstraße 3', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW },
      },
    }
    expect(readingSite(row, profile, projectIntakeDefinitionV1)).toEqual({
      federalState: null,
      municipality: null,
      address: 'Hauptstraße 3',
      source: null,
      confirmed: false,
    })
  })

  it('says an address register placed it, with the Gemeinde the register named (ADR-0172)', () => {
    const register = { kind: 'register' as const, addressId: 'at-bev:5734380', label: 'Herrengasse 16, 8010 Graz', referenceDate: '2025-10-01', resolvedAt: NOW }
    const fact = (value: string) => ({ value, confidence: 'confirmed' as const, source: 'user_confirmed' as const, updatedAt: NOW, evidence: [register] })
    const profile: ProjectProfile = {
      ...empty,
      facts: { federal_state: fact('styria'), site_address: fact('Herrengasse 16, 8010 Graz'), municipality: fact('Graz') },
    }
    expect(readingSite(row, profile, projectIntakeDefinitionV1)).toEqual({
      federalState: 'Steiermark',
      municipality: 'Graz',
      address: 'Herrengasse 16, 8010 Graz',
      source: 'register',
      confirmed: true,
    })
  })

  it('reads no Gemeinde from a municipality fact no register confirmed', () => {
    const profile: ProjectProfile = {
      ...empty,
      facts: { municipality: { value: 'Graz', confidence: 'confirmed', source: 'user_confirmed', updatedAt: NOW } },
    }
    expect(readingSite(row, profile, projectIntakeDefinitionV1).municipality).toBeNull()
  })
})
