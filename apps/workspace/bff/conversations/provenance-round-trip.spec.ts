import { describe, expect, it } from 'vitest'
import { mapServerMessageToChatMessage } from '@/features/chat/lib/server-message-mapper'
import { provenanceFromBackendMetadata } from './agent-answer-metadata'
import { PROVENANCE_WIRE_KEYS, type MessageProvenance } from './message-provenance'

const EVERY_FIELD: Required<Omit<MessageProvenance, 'thinkingSteps' | 'answerDurationMs'>> = {
  answerConfidence: 'medium',
  answerConfidenceCappedReason: 'quote_unverified',
  answerConfidenceReason: 'Ein Zitat fehlt.',
  routingDecision: 'deep',
  escalationReason: 'complex',
  reasoningEffort: 'high',
  skillsActivated: ['pdf'],
  skillsHidden: ['xlsx'],
  citationsRemoved: { count: 1, reasons: ['fabricated'] },
  filesNotRead: [
    { fileName: 'Bestand.pdf', reason: 'pages', pages: 3 },
    { fileName: 'Statik.pdf', reason: 'still_reading' },
  ],
  researchTruncated: true,
  stopped: true,
  interrupted: true,
  truncationReason: 'step_limit',
  degradedReasons: ['basis_unread'],
  deepResearchJobId: 'job-1',
  retrievalLedger: [
    {
      index: 1,
      key: 'round',
      tools: ['search'],
      corpora: ['law'],
      docs: [{ name: 'OIB-RL-2.pdf' }],
      newDocs: ['OIB-RL-2.pdf'],
      hits: 1,
      documents: 1,
    },
  ],
  quoteStamps: [
    {
      text: 'Brandabschnitte',
      status: 'verbatim',
      number: 1,
      title: 'OIB-Richtlinie 2',
      fileName: 'OIB-RL-2.pdf',
      page: 12,
      clause: '3.1',
      url: 'https://www.oib.or.at',
    },
  ],
  confidenceCheck: {
    status: 'judged',
    level: 'medium',
    findings: [{ statement: 'Fluchtweg 40 m', problem: 'unbacked', reason: 'steht nicht da', source: '1' }],
    sourcesChecked: 2,
  },
  answerConfidenceVersion: 2,
  confidencePending: true,
  lookupFoundNothing: true,
  restsOnRecords: true,
}

const wire = Object.fromEntries(
  Object.entries(PROVENANCE_WIRE_KEYS).map(([field, key]) => [key, EVERY_FIELD[field as keyof typeof EVERY_FIELD]])
)

describe('what an answer says about itself is the same after a reload', () => {
  it('from the agent’s wire into the row', () => {
    expect(provenanceFromBackendMetadata(wire)).toEqual(EVERY_FIELD)
  })

  it('from the row into the message, no longer waiting for the check it holds', () => {
    const message = mapServerMessageToChatMessage({
      id: 'm1',
      role: 'assistant',
      content: 'Antwort',
      createdAt: new Date().toISOString(),
      metadata: { provenance: { ...EVERY_FIELD, answerDurationMs: 1200 } },
    } as Parameters<typeof mapServerMessageToChatMessage>[0])
    const { confidencePending, ...settled } = EVERY_FIELD
    expect(confidencePending).toBe(true)
    expect(message).toMatchObject({ ...settled, answerDurationMs: 1200 })
  })
})
