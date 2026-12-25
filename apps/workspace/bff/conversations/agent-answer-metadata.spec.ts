/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { CITATIONS_PAYLOAD_VERSION, decodeCitations } from '@/features/chat/lib/citations'
import {
  encodeBackendSources,
  normalizeAgentAnswerMetadata,
  provenanceFromBackendMetadata,
} from './agent-answer-metadata'

const kbSource = (overrides: Record<string, unknown> = {}) => ({
  number: 1,
  document_id: 'oib-rl-2:2019',
  content: '[KB] OIB-Richtlinie 2, S. 18',
  title: 'OIB-Richtlinie 2',
  citation_key: 'OIB-RL-2.pdf, p.18',
  collection: 'oib_base',
  shelf: 'base',
  source_type: 'knowledge_layer',
  tool: 'knowledge_search',
  origin: 'kb',
  kind: 'building_law',
  lane: 'oib',
  lane_label: 'OIB-Richtlinie',
  file_name: 'OIB-RL-2.pdf',
  page: 18,
  ...overrides,
})

describe('encodeBackendSources', () => {
  it('carries the authority fields the backend stated, verbatim', () => {
    const encoded = encodeBackendSources([kbSource()])

    expect(encoded?.sources[0]).toMatchObject({
      source_type: 'knowledge_layer',
      origin: 'kb',
      shelf: 'base',
      kind: 'building_law',
      lane: 'oib',
      lane_label: 'OIB-Richtlinie',
      collection: 'oib_base',
    })
  })

  it('carries the norm registry binding note when there is one, and nothing when there is not', () => {
    const ris = encodeBackendSources([
      kbSource({
        origin: 'ris',
        source_type: 'ris',
        binding_note: 'In Wien durch die Bauordnung verbindlich erklärt.',
      }),
    ])
    expect(ris?.sources[0].binding_note).toBe('In Wien durch die Bauordnung verbindlich erklärt.')

    const withoutNote = encodeBackendSources([kbSource()])
    expect(withoutNote?.sources[0]).not.toHaveProperty('binding_note')
  })

  it('keeps the click-through locators rather than only the display text', () => {
    const encoded = encodeBackendSources([kbSource()])

    expect(encoded?.sources[0]).toMatchObject({
      document_id: 'oib-rl-2:2019',
      file_name: 'OIB-RL-2.pdf',
      page: 18,
      citation_key: 'OIB-RL-2.pdf, p.18',
      number: 1,
    })
  })

  it('keeps the stored document a source names, so the answer still opens and annotates its own document (QA: a look citation lost it)', () => {
    const plan = '66666666-6666-4666-8666-666666666666'
    const encoded = encodeBackendSources([
      kbSource({ tool: 'look', document_id: `doc:id:${plan}`, stored_document_id: plan, shelf: 'project', kind: 'project', lane: 'project' }),
      kbSource({ stored_document_id: 'col_p:A-101.pdf' }),
    ])

    expect(encoded?.sources[0]).toMatchObject({ document_id: `doc:id:${plan}`, stored_document_id: plan })
    expect(encoded?.sources[1]).not.toHaveProperty('stored_document_id')
    const [citation] = decodeCitations(encoded, new Date('2026-12-10T09:00:00.000Z')) ?? []
    expect(citation?.storedDocumentId).toBe(plan)
  })

  it('keeps the regions a look cited, so a reopened answer still marks each place it names (QA: a reloaded chip opened the bare page)', () => {
    const plan = '77777777-7777-4777-8777-777777777777'
    const door = { box: [0.1, 0.2, 0.15, 0.3], label: 'Tür T30' }
    const stair = { box: [0.5, 0.5, 0.6, 0.7] }
    const encoded = encodeBackendSources([
      kbSource({
        tool: 'look',
        document_id: `doc:id:${plan}`,
        stored_document_id: plan,
        file_name: 'Grundriss_EG.pdf',
        page: 2,
        regions: [door, stair, { box: [0.6, 0.1, 0.4, 0.2] }],
      }),
      kbSource({ file_name: 'B.pdf', regions: [{ box: [0.1, 0.1, 0.2, 0.2], label: 'x'.repeat(900) }] }),
    ])

    expect(encoded?.sources[0].regions).toEqual([door, stair])
    expect(encoded?.sources[1].regions?.[0].label).toHaveLength(500)
    const [citation] = decodeCitations(encoded, new Date('2026-12-11T09:00:00.000Z')) ?? []
    expect(citation?.regions).toEqual([door, stair])
  })

  it('round-trips through the client decoder with the locators intact', () => {
    const encoded = encodeBackendSources([kbSource()])
    const [citation] = decodeCitations(encoded, new Date('2026-08-18T09:00:00.000Z')) ?? []

    expect(citation).toMatchObject({
      sourceType: 'knowledge_layer',
      origin: 'kb',
      documentId: 'oib-rl-2:2019',
      fileName: 'OIB-RL-2.pdf',
      page: 18,
      number: 1,
    })
  })

  it('drops an entry the reader would choke on rather than losing the whole row', () => {
    const encoded = encodeBackendSources([
      kbSource({ page: 0 }),
      kbSource({ file_name: 'B.pdf', page: 4 }),
    ])

    expect(encoded?.sources).toHaveLength(2)
    expect(encoded?.sources[0]).not.toHaveProperty('page')
    expect(decodeCitations(encoded, new Date())).toHaveLength(2)
  })

  it('drops a source with nothing identifying on it', () => {
    expect(encodeBackendSources([{ source_type: 'web' }])).toBeUndefined()
  })

  it('drops non-object entries without failing the rest', () => {
    const encoded = encodeBackendSources([null, 'nonsense', kbSource()])
    expect(encoded?.sources).toHaveLength(1)
  })

  it('is undefined for an empty or non-array payload, so no key is written', () => {
    expect(encodeBackendSources([])).toBeUndefined()
    expect(encodeBackendSources(undefined)).toBeUndefined()
    expect(encodeBackendSources({ sources: [] })).toBeUndefined()
  })

  it('bounds the array and the free text, because this lands in jsonb', () => {
    const many = Array.from({ length: 250 }, (_, index) =>
      kbSource({ file_name: `doc-${index}.pdf` })
    )
    expect(encodeBackendSources(many)?.sources).toHaveLength(200)

    const long = encodeBackendSources([kbSource({ content: 'x'.repeat(1000) })])
    expect(long?.sources[0].content).toHaveLength(400)
  })
})

describe('provenanceFromBackendMetadata', () => {
  it('carries the confidence level AND its reason — the level alone is the complaint', () => {
    expect(
      provenanceFromBackendMetadata({
        answer_confidence: 'low',
        answer_confidence_reason: 'Nur eine Quelle, und die ist ein Leitfaden.',
      })
    ).toEqual({
      answerConfidence: 'low',
      answerConfidenceReason: 'Nur eine Quelle, und die ist ein Leitfaden.',
    })
  })

  it('carries the deterministic cap reason alongside the level it capped', () => {
    expect(
      provenanceFromBackendMetadata({
        answer_confidence: 'low',
        answer_confidence_reason: 'Zitat nicht belegbar.',
        answer_confidence_capped_reason: 'quote_unverified',
      })
    ).toMatchObject({ answerConfidenceCappedReason: 'quote_unverified' })
  })

  it('carries the routing, the escalation ask and the skills the server-side persist wrote', () => {
    expect(
      provenanceFromBackendMetadata({
        routing_decision: 'meta',
        escalation_reason: 'Viele Quellen gegeneinander zu lesen.',
        skills_activated: ['piloti-cards'],
        skills_hidden: ['house-voice'],
      })
    ).toEqual({
      routingDecision: 'meta',
      escalationReason: 'Viele Quellen gegeneinander zu lesen.',
      skillsActivated: ['piloti-cards'],
      skillsHidden: ['house-voice'],
    })
  })

  it('carries the deep-research job pointer', () => {
    expect(provenanceFromBackendMetadata({ deep_research_job_id: 'job_42' })).toEqual({
      deepResearchJobId: 'job_42',
    })
  })

  it('carries the marks the run left on its own answer', () => {
    expect(
      provenanceFromBackendMetadata({
        research_truncated: true,
        truncation_reason: 'wall_clock',
        degraded_reasons: ['no_valid_citations'],
        citations_removed: { count: 2, reasons: ['url_not_in_registry'] },
      })
    ).toEqual({
      researchTruncated: true,
      truncationReason: 'wall_clock',
      degradedReasons: ['no_valid_citations'],
      citationsRemoved: { count: 2, reasons: ['url_not_in_registry'] },
    })
  })

  it('stores a stopped answer as stopped, and nothing else as one', () => {
    const result =
      normalizeAgentAnswerMetadata({ answer_confidence: 'medium', stopped: true }) ?? {}
    expect(result).not.toHaveProperty('stopped')
    expect((result.provenance as { stopped?: unknown }).stopped).toBe(true)
    expect(provenanceFromBackendMetadata({ stopped: 'true' })).toBeNull()
  })

  it('yields nothing when the turn reported nothing', () => {
    expect(provenanceFromBackendMetadata({ cards: [] })).toBeNull()
  })

  it('refuses a level outside the enum instead of inventing one', () => {
    expect(
      provenanceFromBackendMetadata({
        answer_confidence: 'certain',
        answer_confidence_reason: 'Sicher.',
      })
    ).toEqual({ answerConfidenceReason: 'Sicher.' })
  })
})

describe('normalizeAgentAnswerMetadata', () => {
  it('lifts the quote stamps into provenance and drops the wire key', () => {
    const result = normalizeAgentAnswerMetadata({
      quote_stamps: [{ text: 'Wände sind in REI 90 auszuführen.', status: 'not_found' }, { text: '', status: 'verbatim' }],
    })
    expect(result).not.toHaveProperty('quote_stamps')
    expect((result?.provenance as { quoteStamps?: unknown }).quoteStamps).toEqual([
      { text: 'Wände sind in REI 90 auszuführen.', status: 'not_found' },
    ])
  })

  const backendMetadata = {
    cards: [{ type: 'memory_proposal' }],
    sources: [kbSource()],
    answer_confidence: 'medium',
    answer_confidence_reason: 'Zwei übereinstimmende Fundstellen.',
    deep_research_job_id: 'job_7',
  }

  it('translates the wire keys into the contract every reader of a message row uses', () => {
    const result = normalizeAgentAnswerMetadata(backendMetadata)

    expect(result?.citations).toMatchObject({ v: CITATIONS_PAYLOAD_VERSION })
    expect(result?.provenance).toEqual({
      answerConfidence: 'medium',
      answerConfidenceReason: 'Zwei übereinstimmende Fundstellen.',
      deepResearchJobId: 'job_7',
    })
  })

  it('removes the wire spelling so the column holds one dialect', () => {
    const result =
      normalizeAgentAnswerMetadata({
        ...backendMetadata,
        research_truncated: true,
        truncation_reason: 'wall_clock',
        degraded_reasons: ['no_report_file'],
        citations_removed: { count: 1, reasons: ['unverifiable'] },
        retrieval_ledger: [{ index: 0, key: 'k', docs: [], new_docs: [] }],
      }) ?? {}

    for (const key of [
      'sources',
      'read_sources',
      'answer_confidence',
      'answer_confidence_reason',
      'deep_research_job_id',
      'research_truncated',
      'truncation_reason',
      'degraded_reasons',
      'citations_removed',
      'retrieval_ledger',
    ]) {
      expect(result).not.toHaveProperty(key)
    }
  })

  it('translates read_sources into the readSources envelope the mapper restores', () => {
    const result = normalizeAgentAnswerMetadata({
      sources: [kbSource()],
      read_sources: [
        {
          document_id: 'doc:base_corpus:oib-rl_3.pdf',
          citation_key: 'OIB-RL-3.pdf, p.4',
          file_name: 'OIB-RL-3.pdf',
          page: 4,
          kind: 'building_law',
          lane: 'building_law_oib',
        },
      ],
    })

    expect(result?.readSources).toMatchObject({ v: CITATIONS_PAYLOAD_VERSION })
    const decoded = decodeCitations(result?.readSources, new Date('2026-09-01T10:00:00.000Z'))
    expect(decoded).toHaveLength(1)
    expect(decoded![0]).toMatchObject({ fileName: 'OIB-RL-3.pdf', page: 4 })
  })

  it('stores read_sources as identity + placement only — no prose, clause or score', () => {
    const result = normalizeAgentAnswerMetadata({
      read_sources: [
        {
          document_id: 'doc:base_corpus:oib-rl_3.pdf',
          citation_key: 'OIB-RL-3.pdf, p.4',
          file_name: 'OIB-RL-3.pdf',
          page: 4,
          collection: 'oib_base',
          kind: 'building_law',
          lane: 'building_law_oib',
          lane_label: 'OIB-Richtlinie',
          title: 'OIB-Richtlinie 3',
          content: '[KB] OIB-RL-3.pdf, p.4 — Die Fluchtweglänge darf 40 m nicht überschreiten.',
          snippet: 'Die Fluchtweglänge darf 40 m nicht überschreiten.',
          clause: '3.5.2',
          score: 0.87,
          number: 2,
          source_type: 'knowledge_layer',
          tool: 'knowledge_search',
          origin: 'kb',
        },
      ],
    })

    const stored = (result?.readSources as { sources: Record<string, unknown>[] }).sources[0]
    expect(stored).toMatchObject({ file_name: 'OIB-RL-3.pdf', page: 4 })
    for (const key of [
      'content',
      'snippet',
      'clause',
      'score',
      'number',
      'source_type',
      'tool',
      'origin',
    ]) {
      expect(stored).not.toHaveProperty(key)
    }
    const decoded = decodeCitations(result?.readSources, new Date('2026-09-01T10:00:00.000Z'))
    expect(decoded![0]).toMatchObject({ fileName: 'OIB-RL-3.pdf', page: 4 })
  })

  it('stores the English names for a source an older pod still describes in German', () => {
    const result = normalizeAgentAnswerMetadata({
      sources: [
        kbSource({
          kind: 'building_law',
          lane: 'baurecht_oib_leitfaden',
          binding_status: 'verbindlich_erklaert',
          rank: 'landesgesetz',
          punkt: '3.5.2',
        } as Record<string, unknown>),
      ],
    })
    const stored = (result?.citations as { sources: Record<string, unknown>[] }).sources[0]
    expect(stored).toMatchObject({
      kind: 'building_law',
      lane: 'building_law_oib_guide',
      binding_status: 'declared_binding',
      clause: '3.5.2',
    })
    expect(stored).not.toHaveProperty('punkt')
  })

  it('keeps storing the passage fields for cited sources', () => {
    const result = normalizeAgentAnswerMetadata({
      sources: [kbSource({ clause: '3.5.2', score: 0.87 })],
    })
    const stored = (result?.citations as { sources: Record<string, unknown>[] }).sources[0]
    expect(stored).toMatchObject({
      content: '[KB] OIB-Richtlinie 2, S. 18',
      clause: '3.5.2',
      score: 0.87,
    })
  })

  it("normalizes a row that carries ONLY the run's marks", () => {
    const result = normalizeAgentAnswerMetadata({
      messageType: 'agent_response',
      research_truncated: true,
      truncation_reason: 'wall_clock',
      degraded_reasons: ['no_valid_citations'],
    })

    expect(result?.provenance).toEqual({
      researchTruncated: true,
      truncationReason: 'wall_clock',
      degradedReasons: ['no_valid_citations'],
    })
    expect(result?.messageType).toBe('agent_response')
  })

  it('translates the backend-written retrieval ledger into provenance, one dialect', () => {
    const result =
      normalizeAgentAnswerMetadata({
        messageType: 'agent_response',
        retrieval_ledger: [
          {
            index: 0,
            key: 'status.retrieval.withQuery',
            tools: ['knowledge_search'],
            corpora: ['knowledge'],
            query: 'Fluchtweglänge GK4',
            docs: [{ name: 'OIB-RL_2.pdf', detail: 'p.12' }],
            new_docs: ['OIB-RL_2.pdf'],
            hits: 1,
            documents: 1,
          },
        ],
      }) ?? {}

    expect(result).not.toHaveProperty('retrieval_ledger')
    expect(result.provenance).toEqual({
      retrievalLedger: [
        {
          index: 0,
          key: 'status.retrieval.withQuery',
          tools: ['knowledge_search'],
          corpora: ['knowledge'],
          query: 'Fluchtweglänge GK4',
          docs: [{ name: 'OIB-RL_2.pdf', detail: 'p.12' }],
          newDocs: ['OIB-RL_2.pdf'],
          hits: 1,
          documents: 1,
        },
      ],
    })
  })

  it('never overwrites what the browser wrote — it saw the whole turn', () => {
    const result = normalizeAgentAnswerMetadata({
      ...backendMetadata,
      citations: { v: CITATIONS_PAYLOAD_VERSION, sources: [{ url: 'https://ris.bka.gv.at/x' }] },
      provenance: { answerConfidence: 'high' },
    })

    expect(result?.citations).toEqual({
      v: CITATIONS_PAYLOAD_VERSION,
      sources: [{ url: 'https://ris.bka.gv.at/x' }],
    })
    expect(result?.provenance).toEqual({ answerConfidence: 'high' })
  })

  it('passes a browser-written payload through by identity, so the common path costs nothing', () => {
    const clientMetadata = {
      messageType: 'agent_response',
      citations: { v: CITATIONS_PAYLOAD_VERSION, sources: [] },
    }
    expect(normalizeAgentAnswerMetadata(clientMetadata)).toBe(clientMetadata)
  })

  it('stores the question a turn ended on as the prompt the reader answers after a reload', () => {
    const result = normalizeAgentAnswerMetadata({
      pending_interaction: {
        interaction_id: 'int-1',
        input: 'choice',
        text: 'Welches Modell?',
        options: [
          { id: '1', label: 'Castle.ifc' },
          { id: '2', label: 'Institute.ifc' },
        ],
        placeholder: null,
        expires_at: 0,
      },
    })
    expect(result?.prompt).toEqual({
      promptId: 'int-1',
      promptInputType: 'choice',
      promptOptions: [
        { id: '1', label: 'Castle.ifc' },
        { id: '2', label: 'Institute.ifc' },
      ],
    })
    expect(result).not.toHaveProperty('pending_interaction')
  })

  it('keeps which decision the turn waits for', () => {
    const result = normalizeAgentAnswerMetadata({
      pending_interaction: { interaction_id: 'int-1', input: 'text', text: 'Files: Share file', options: [], placeholder: null, proposal_id: 'prop-1', expires_at: 0 },
    })
    expect(result?.prompt).toEqual({ promptId: 'int-1', promptInputType: 'text', promptProposalId: 'prop-1' })
  })

  it('tolerates no metadata at all', () => {
    expect(normalizeAgentAnswerMetadata(undefined)).toBeUndefined()
  })
})
