/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/sharing/registry', () => ({
  describeResource: () => ({
    deepLink: (id: string, options?: { projectId?: string }) =>
      options?.projectId
        ? `/app/projects/${options.projectId}/chat?session=${id}`
        : `/app/chat?session=${id}`,
  }),
}))

import { parseCitationLink } from '@/features/chat/lib/citations/deep-link'
import { answerEvidence } from './answer-evidence'

const THREAD = 's_11111111_1111_4111_8111_111111111111'
const STORED = '55555555-5555-4555-8555-555555555555'
const PROJECT = '44444444-4444-4444-8444-444444444444'
const createdAt = new Date('2026-10-21T09:00:30.000Z')

const stored = {
  citations: {
    v: 1,
    sources: [
      {
        file_name: 'Brandschutzkonzept.pdf',
        document_id: 'col_p:Brandschutzkonzept.pdf',
        collection: 'col_p',
        title: 'Brandschutzkonzept',
        page: 3,
        number: 1,
        shelf: 'project',
        is_cited: true,
      },
      {
        file_name: 'Brandschutzkonzept.pdf',
        document_id: 'col_p:Brandschutzkonzept.pdf',
        collection: 'col_p',
        title: 'Brandschutzkonzept',
        page: 9,
        shelf: 'project',
        is_cited: false,
      },
    ],
  },
  provenance: { confidencePending: true },
  stages: {
    confidence: {
      answerConfidence: 'medium',
      answerConfidenceCappedReason: 'open_point',
      answerConfidenceVersion: 2,
      confidenceCheck: {
        status: 'judged',
        level: 'medium',
        findings: [{ statement: 'Höchstens 40 m.', problem: 'unbacked', reason: 'Seite 3 nennt keinen Wert.', source: 'Brandschutzkonzept, S. 3' }],
      },
    },
  },
}

const at = (seconds: number) => new Date(createdAt.getTime() + seconds * 1_000)
const read = (metadata: unknown, now = at(5)) => answerEvidence({ metadata, createdAt }, { conversationId: THREAD, projectId: null }, now)

describe('answerEvidence', () => {
  it('carries the passage behind each number, where it stands, and what nothing backs', () => {
    const [cited] = stored.citations.sources
    const region = { box: [0.1, 0.4, 0.5, 0.42] }
    const sources = [
      { ...cited, stored_document_id: STORED, content: 'Laufbreite mindestens 1,20 m', regions: [region] },
      { ...cited, stored_document_id: STORED, number: 4 },
    ]
    const evidence = read({ ...stored, citations: { v: 1, sources } })
    expect(evidence.sources).toHaveLength(1)
    expect(evidence.sources?.[0]).toMatchObject({ numbers: [1, 4], quote: 'Laufbreite mindestens 1,20 m', regions: [region] })
    const unstored = read({ ...stored, citations: { v: 1, sources: [{ ...cited, content: 'Laufbreite' }] } }).sources?.[0]
    expect(unstored?.kind).toBe('building_law')
    expect(unstored).not.toHaveProperty('quote')
    expect(evidence.doubts).toEqual([{ statement: 'Höchstens 40 m.', reason: 'Seite 3 nennt keinen Wert.' }])
  })

  it('keeps the passages of a text file apart, though none of them has a page', () => {
    const page = { ...stored.citations.sources[0], file_name: 'Baubesprechung.md', stored_document_id: STORED }
    const sources = [
      { ...page, page: 1, number: 1, snippet: 'Frist am 3. Mai' },
      { ...page, page: 2, number: 2, snippet: 'Statik beauftragt' },
    ]
    const found = read({ ...stored, citations: { v: 1, sources } }).sources ?? []
    expect(found.map(({ numbers, quote, page }) => ({ numbers, quote, page }))).toEqual([
      { numbers: [1], quote: 'Frist am 3. Mai', page: undefined },
      { numbers: [2], quote: 'Statik beauftragt', page: undefined },
    ])
  })

  it('lists the cited sources with a link that opens the cited page, and the stored confidence', () => {
    const evidence = answerEvidence(
      { metadata: stored, createdAt },
      { conversationId: THREAD, projectId: PROJECT, origin: 'https://app.piloti.at' },
    )
    expect(evidence.sources).toHaveLength(1)
    const [source] = evidence.sources ?? []
    expect(source).toMatchObject({ documentId: 'col_p:Brandschutzkonzept.pdf', name: 'Brandschutzkonzept', page: 3 })
    const url = new URL(source?.url ?? '')
    expect(url.origin + url.pathname).toBe(`https://app.piloti.at/app/projects/${PROJECT}/chat`)
    expect(url.searchParams.get('session')).toBe(THREAD)
    expect(parseCitationLink(url.searchParams.get('cite'))?.documentId).toBe('col_p:Brandschutzkonzept.pdf')
    expect(evidence.confidence).toEqual({ level: 'medium', reason: 'Seite 3 nennt keinen Wert.', cappedReason: 'open_point' })
    expect(evidence.confidencePending).toBeUndefined()
  })

  it('leaves the link relative where the deployment pins no origin', () => {
    const evidence = answerEvidence({ metadata: stored, createdAt }, { conversationId: THREAD, projectId: null })
    expect(evidence.sources?.[0]?.url.startsWith(`/app/chat?session=${THREAD}&cite=`)).toBe(true)
  })

  it('links a web source to its own address', () => {
    const evidence = answerEvidence(
      {
        metadata: {
          citations: { v: 1, sources: [{ url: 'https://www.ris.bka.gv.at/x', title: 'RIS', origin: 'ris', is_cited: true }] },
        },
        createdAt,
      },
      { conversationId: THREAD, projectId: null },
    )
    expect(evidence.sources?.[0]).toMatchObject({ name: 'RIS', url: 'https://www.ris.bka.gv.at/x' })
  })

  it('gives a law passage the public address its line holds, and an uploaded file the link that opens the cited page', () => {
    const address = 'https://www.ris.bka.gv.at/Dokumente/LrStmk/LST40017436/LST40017436.html'
    const law = { file_name: 'StBTV 2020, § 1', title: 'StBTV 2020', collection: 'ris/LrKons/Steiermark', clause: '§ 1', shelf: 'base', doc_class: 'law', public_url: address, is_cited: true }
    const guideline = { file_name: 'oib-rl_2.pdf', document_id: 'col_b:oib-rl_2.pdf', collection: 'col_b', title: 'OIB-Richtlinie 2', page: 4, shelf: 'base', doc_class: 'oib_guideline', public_url: 'https://www.oib.or.at/x', is_cited: true }
    const { sources } = read({ citations: { v: 1, sources: [law, guideline] } })
    expect(sources?.find((source) => source.clause === '§ 1')?.url).toBe(address)
    expect(sources?.find((source) => source.page === 4)?.url).toContain('&cite=')
  })

  it('carries the binding act stored on a cited source route', () => {
    const route = { work_id: 'work:wbtv', designation: 'WBTV', provision: 'WBTV 2023, LGBl. 14/2024' }
    const { sources } = read({
      citations: { v: 1, sources: [{ file_name: 'oib-rl-2.pdf', document_id: 'col_b:oib-rl-2.pdf', title: 'OIB-Richtlinie 2', page: 26, shelf: 'base', doc_class: 'oib_guideline', work_id: 'work:oib-rl-2', designation: 'OIB-Richtlinie 2', route, is_cited: true }] },
    })
    expect(sources?.[0]?.binding).toBe('WBTV 2023, LGBl. 14/2024 (WBTV)')
  })

  it('says the confidence is still being checked until its stage lands, and no longer once its time is over', () => {
    const waiting = { provenance: { confidencePending: true } }
    expect(read(waiting)).toEqual({ confidencePending: true })
    expect(read(waiting, at(600))).toEqual({})
    expect(read({ ...waiting, stages: { confidence: { confidenceCheck: { status: 'unavailable', findings: [] } } } })).toEqual({})
  })

  it('names a condition the answer left out as that, never as a doubt or as the reason for the level', () => {
    const left = { statement: 'At most 40 m.', problem: 'omitted', reason: 'Only if the room is not subdivided.', source: '[1] Guideline' }
    const confidenceCheck = { status: 'judged', level: 'high', findings: [left], sourcesChecked: 1 }

    expect(read({ stages: { confidence: { answerConfidence: 'high', confidenceCheck } } })).toEqual({
      confidence: { level: 'high' },
      conditionsNotMentioned: [{ statement: left.statement, reason: left.reason }],
    })
  })

  it('states no confidence for an answer nothing was checked in, also when an old one was stored as high', () => {
    const confidenceCheck = { status: 'judged', level: 'high', findings: [], sourcesChecked: 0 }

    expect(read({ stages: { confidence: { answerConfidence: 'high', confidenceCheck } } })).toEqual({})
  })

  it('reads no level from the provenance, where no answer stores one', () => {
    expect(read({ provenance: { answerConfidence: 'high' } })).toEqual({})
  })

  it('carries no key for what the message does not store', () => {
    expect(answerEvidence({ metadata: null, createdAt }, { conversationId: THREAD, projectId: null })).toEqual({})
    expect(answerEvidence({ metadata: { citations: { v: 1, sources: [] } }, createdAt }, { conversationId: THREAD, projectId: null })).toEqual({})
  })

  it('reports an answer the search found nothing for as ungrounded', () => {
    const evidence = answerEvidence(
      {
        metadata: {
          provenance: { lookupFoundNothing: true },
          stages: { confidence: { answerConfidence: 'low', confidenceCheck: { status: 'judged', level: 'low', findings: [] } } },
        },
        createdAt,
      },
      { conversationId: THREAD, projectId: null },
    )
    expect(evidence).toEqual({ confidence: { level: 'low', lookupFoundNothing: true } })
  })
})
