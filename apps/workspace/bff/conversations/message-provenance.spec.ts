/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import {
  boundSteps,
  MAX_THINKING_STEPS,
  sanitizeProvenance,
  sanitizeThinkingSteps,
} from './message-provenance'

const step = (overrides: Record<string, unknown> = {}) => ({
  id: 's1',
  userMessageId: 'm1',
  timestamp: '2026-07-30T09:00:00.000Z',
  isComplete: true,
  kind: 'tool',
  tool: 'knowledge_search',
  ...overrides,
})

describe('sanitizeProvenance', () => {
  it('keeps the skills the turn activated, bounded, and drops an empty list', () => {
    expect(
      sanitizeProvenance({
        skillsActivated: ['piloti-cards', 'gebaeudeklasse', 42],
        skillsHidden: ['house-voice'],
      })
    ).toEqual({
      skillsActivated: ['piloti-cards', 'gebaeudeklasse'],
      skillsHidden: ['house-voice'],
    })
    expect(sanitizeProvenance({ skillsActivated: [] })).toBeNull()
  })

  it('drops everything it does not know about', () => {
    const result = sanitizeProvenance({
      answerConfidence: 'high',
      somethingNew: 'x'.repeat(10_000),
      thinkingSteps: [step({ content: 'x'.repeat(100_000), rawPayload: 'y'.repeat(100_000) })],
    })

    expect(result).not.toHaveProperty('somethingNew')
    expect(result!.thinkingSteps![0]).not.toHaveProperty('content')
    expect(result!.thinkingSteps![0]).not.toHaveProperty('rawPayload')
  })

  it('caps reasons and truncates the step list', () => {
    const result = sanitizeProvenance({
      answerConfidenceReason: 'a'.repeat(5_000),
      escalationReason: 'c'.repeat(5_000),
      thinkingSteps: Array.from({ length: 5_000 }, (_, index) => step({ id: `s${index}` })),
    })

    expect(result!.answerConfidenceReason).toHaveLength(600)
    expect(result!.escalationReason).toHaveLength(600)
    expect(result!.thinkingSteps).toHaveLength(MAX_THINKING_STEPS)
  })

  it('at the cap, drops the oldest technical steps first and keeps every call row and the last round', () => {
    const calls = Math.ceil(MAX_THINKING_STEPS / 3) + 40
    const steps = Array.from({ length: calls }, (_, n) => [
      step({ id: `status:${n}`, kind: 'status', slot: 'status.retrieval' }),
      step({ id: `call:${n}`, kind: 'action', round: n, action: { verb: 'search', status: 'ok' } }),
      step({ id: `sources:${n}`, kind: 'sources', round: n, tool: 'knowledge_search' }),
    ]).flat()
    const kept = sanitizeThinkingSteps(steps)!
    expect(kept).toHaveLength(MAX_THINKING_STEPS)
    const ids = new Set(kept.map((s) => s.id))
    for (let n = 0; n < calls; n += 1) {
      expect(ids.has(`call:${n}`)).toBe(true)
      expect(ids.has(`sources:${n}`)).toBe(true)
    }
    const excess = steps.length - MAX_THINKING_STEPS
    expect(ids.has(`status:${excess - 1}`)).toBe(false)
    expect(ids.has(`status:${excess}`)).toBe(true)
    expect(kept.map((s) => s.id)).toEqual(steps.map((s) => s.id).filter((id) => ids.has(id)))
  })

  it('keeps the connector a call used, and only as an id', () => {
    const id = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
    const stored = (connectorId: string) =>
      sanitizeThinkingSteps([step({ id: 'c', kind: 'action', action: { verb: 'workspace', status: 'ok', connectorId } })])?.[0]?.action?.connectorId
    expect(stored(id)).toBe(id)
    expect(stored('../organizations')).toBeUndefined()
  })

  it('reads a stored subagent row and whose step it was, and keeps the row at the cap', () => {
    const planner = step({
      id: 'subagent:sa_2',
      kind: 'status',
      tool: undefined,
      slot: 'subagent:planner-agent',
      subagentRunId: 'sa_1',
      detail: { name: 'planner-agent', status: 'ok', description: 'Fluchtweglänge' },
    })
    const search = step({ id: 'tool:1', subagentRunId: 'sa_2' })
    const stored = JSON.parse(JSON.stringify([planner, search]))
    expect(sanitizeThinkingSteps(stored)).toEqual(stored)

    const filler = Array.from({ length: MAX_THINKING_STEPS }, (_, n) => step({ id: `status:${n}`, kind: 'status', slot: 'synthesis' }))
    const kept = sanitizeThinkingSteps([planner, search, ...filler])!
    expect(kept).toHaveLength(MAX_THINKING_STEPS)
    expect(kept[0].id).toBe('subagent:sa_2')
  })

  it('drops a call row only when nothing technical is left, oldest first', () => {
    const steps = Array.from({ length: MAX_THINKING_STEPS + 5 }, (_, n) =>
      step({ id: `call:${n}`, kind: 'action', action: { verb: 'read', status: 'ok' } })
    )
    const kept = boundSteps(sanitizeThinkingSteps(steps)!)
    expect(kept).toHaveLength(MAX_THINKING_STEPS)
    expect(kept[0].id).toBe('call:5')
    expect(kept.at(-1)!.id).toBe(`call:${MAX_THINKING_STEPS + 4}`)
  })

  it('bounds citationsRemoved, and coerces its count', () => {
    const result = sanitizeProvenance({
      citationsRemoved: {
        count: 3.7,
        reasons: Array.from({ length: 100 }, () => 'r'.repeat(500)),
      },
    })

    expect(result!.citationsRemoved!.count).toBe(3)
    expect(result!.citationsRemoved!.reasons).toHaveLength(20)
    expect(result!.citationsRemoved!.reasons[0]).toHaveLength(120)
  })

  it('returns null for anything with nothing usable in it', () => {
    expect(sanitizeProvenance(null)).toBeNull()
    expect(sanitizeProvenance('nope')).toBeNull()
    expect(sanitizeProvenance([])).toBeNull()
    expect(sanitizeProvenance({})).toBeNull()
    expect(sanitizeProvenance({ thinkingSteps: [] })).toBeNull()
  })
})

describe('the truncation flag survives storage', () => {
  it('accepts nothing but literal true', () => {
    expect(sanitizeProvenance({ researchTruncated: 'yes' })).toBeNull()
    expect(sanitizeProvenance({ researchTruncated: 1 })).toBeNull()
    expect(sanitizeProvenance({ researchTruncated: false })).toBeNull()
  })
})

describe('why the run stopped, and what it cost', () => {
  it('keeps the degradations, de-duplicated', () => {
    expect(
      sanitizeProvenance({
        degradedReasons: [
          'no_report_file',
          'no_valid_citations',
          'cards_generation_failed',
          'basis_unread',
          'no_report_file',
        ],
      })
    ).toEqual({
      degradedReasons: [
        'no_report_file',
        'no_valid_citations',
        'cards_generation_failed',
        'basis_unread',
      ],
    })
  })

  it('drops an unknown degradation without losing the ones beside it', () => {
    expect(sanitizeProvenance({ degradedReasons: ['quantum_flux', 'no_report_file'] })).toEqual({
      degradedReasons: ['no_report_file'],
    })
  })

  it('writes no key for an empty list — that is not a claim', () => {
    expect(sanitizeProvenance({ degradedReasons: [] })).toBeNull()
    expect(sanitizeProvenance({ degradedReasons: ['quantum_flux'] })).toBeNull()
    expect(sanitizeProvenance({ degradedReasons: 'no_report_file' })).toBeNull()
  })
})

describe('a stored step is the wire v2 shape and nothing else', () => {
  it('keeps each kind with the fields it carries', () => {
    const lanes = [
      { key: 'building_law_oib', label: 'OIB-Richtlinie', hitCount: 2, sources: [], signal: 'law' },
    ]
    const result = sanitizeProvenance({
      thinkingSteps: [
        step({
          id: 'status:retrieval:0',
          kind: 'retrieval',
          tool: undefined,
          round: 0,
          turnEvent: { key: 'status.retrieval.plain' },
        }),
        step({
          id: 'status:checkpoint:0',
          kind: 'status',
          tool: undefined,
          slot: 'checkpoint:0',
          detail: { round: 0, hasConclusion: true, source: 'argument', tools: ['a', 'b'] },
        }),
        step({ id: 'sources:0:knowledge_search:1', kind: 'sources', round: 0, traceLanes: lanes }),
        step({
          id: 'skill:oib-brandschutznachweis',
          kind: 'skill',
          tool: undefined,
          skill: 'oib-brandschutznachweis',
        }),
        step({ id: 'clarification', kind: 'clarification', tool: undefined }),
        step({ id: 'tool:call_1', scope: 'deep' }),
      ],
    })
    expect(result!.thinkingSteps).toEqual([
      {
        id: 'status:retrieval:0',
        userMessageId: 'm1',
        timestamp: '2026-07-30T09:00:00.000Z',
        isComplete: true,
        kind: 'retrieval',
        round: 0,
        turnEvent: { key: 'status.retrieval.plain' },
      },
      {
        id: 'status:checkpoint:0',
        userMessageId: 'm1',
        timestamp: '2026-07-30T09:00:00.000Z',
        isComplete: true,
        kind: 'status',
        slot: 'checkpoint:0',
        detail: { round: 0, hasConclusion: true, source: 'argument', tools: ['a', 'b'] },
      },
      {
        id: 'sources:0:knowledge_search:1',
        userMessageId: 'm1',
        timestamp: '2026-07-30T09:00:00.000Z',
        isComplete: true,
        kind: 'sources',
        round: 0,
        tool: 'knowledge_search',
        traceLanes: lanes,
      },
      {
        id: 'skill:oib-brandschutznachweis',
        userMessageId: 'm1',
        timestamp: '2026-07-30T09:00:00.000Z',
        isComplete: true,
        kind: 'skill',
        skill: 'oib-brandschutznachweis',
      },
      {
        id: 'clarification',
        userMessageId: 'm1',
        timestamp: '2026-07-30T09:00:00.000Z',
        isComplete: true,
        kind: 'clarification',
      },
      {
        id: 'tool:call_1',
        userMessageId: 'm1',
        timestamp: '2026-07-30T09:00:00.000Z',
        isComplete: true,
        kind: 'tool',
        tool: 'knowledge_search',
        scope: 'deep',
      },
    ])
  })

  it('refuses the pre-v2 shape: no kind, no step', () => {
    const legacy = {
      id: 's1',
      userMessageId: 'm1',
      functionName: 'status:retrieval:0',
      displayName: '',
      category: 'tasks',
      timestamp: '2026-07-30T09:00:00.000Z',
      isComplete: true,
    }
    expect(sanitizeProvenance({ thinkingSteps: [legacy] })).toBeNull()
    expect(sanitizeProvenance({ thinkingSteps: [step({ kind: 'llm' })] })).toBeNull()
  })

  it('drops the old display fields and anything a step must never carry', () => {
    const result = sanitizeProvenance({
      thinkingSteps: [
        step({
          functionName: 'x',
          displayName: 'y',
          category: 'tools',
          isTopLevel: true,
          isDeepResearch: true,
          payload: 'p',
        }),
      ],
    })
    expect(Object.keys(result!.thinkingSteps![0]).sort()).toEqual(
      ['id', 'isComplete', 'kind', 'timestamp', 'tool', 'userMessageId'].sort()
    )
  })

  it('bounds a technical detail: scalars and short lists only', () => {
    const detail = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]))
    const result = sanitizeProvenance({
      thinkingSteps: [
        step({
          kind: 'status',
          slot: 'budget',
          detail: { ...detail, nested: { a: 1 }, nan: Number.NaN },
        }),
        step({ id: 's2', kind: 'status', slot: 'budget', detail: { nested: { a: 1 } } }),
      ],
    })
    expect(Object.keys(result!.thinkingSteps![0].detail!)).toHaveLength(16)
    expect(result!.thinkingSteps![1]).not.toHaveProperty('detail')
  })

  it('keeps each document of a file run whole and beside its own id', () => {
    const name = `${'Leistungsverzeichnis Baumeisterarbeiten '.repeat(2)}Haus A.docx`
    const other = name.replace('Haus A', 'Haus B')
    const detail = { documents: [name, other, 'Raumliste.xlsx'], document_ids: ['doc-1', '', 'doc-3'], editing: [''] }

    const result = sanitizeProvenance({ thinkingSteps: [step({ kind: 'status', slot: 'file-run:1', detail })] })

    expect(result!.thinkingSteps![0].detail).toEqual({ documents: detail.documents, document_ids: detail.document_ids })
  })
})

describe('a stopped answer says so after a reload', () => {
  it('keeps the mark, and only literal true', () => {
    expect(sanitizeProvenance({ stopped: true })).toEqual({ stopped: true })
    expect(sanitizeProvenance({ stopped: 'yes' })).toBeNull()
    expect(sanitizeProvenance({ stopped: false })).toBeNull()
  })
})

describe('a step stored before the English names', () => {
  it('reads its lanes and its locator event in English', () => {
    const formerAgentLane = 'office_piloti'
    const result = sanitizeProvenance({
      thinkingSteps: [
        step({
          kind: 'sources',
          traceLanes: [
            { key: 'building_law_ris', label: 'Rechtsquelle', hitCount: 1, sources: [], signal: 'law', kind: 'building_law' },
            {
              key: formerAgentLane,
              label: 'Dokument',
              hitCount: 1,
              sources: [],
              signal: 'office',
              kind: 'office',
            },
            {
              key: 'office_agent',
              label: '{productName}-Dokument',
              hitCount: 1,
              sources: [],
              signal: 'office',
              kind: 'office',
            },
          ],
        }),
        step({
          kind: 'retrieval',
          turnEvent: { key: 'status.retrieval.punkt', values: { document: 'OIB-RL 2', punkt: '3.5.2' } },
        }),
      ],
    })
    expect(result!.thinkingSteps![0].traceLanes!.map((lane) => [lane.key, lane.kind])).toEqual([
      ['building_law_ris', 'building_law'],
      [formerAgentLane, 'office'],
      ['office_agent', 'office'],
    ])
    expect(result!.thinkingSteps![1].turnEvent).toEqual({
      key: 'status.retrieval.clause',
      values: { document: 'OIB-RL 2', clause: '3.5.2' },
    })
  })
})

describe('the turn event on a stored step', () => {
  it('caps every string and the number of values, and drops a keyless event', () => {
    const values = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`k${i}`, 'v'.repeat(500)])
    )
    const result = sanitizeProvenance({
      thinkingSteps: [
        step({ turnEvent: { key: 'x'.repeat(500), values } }),
        step({ id: 's2', turnEvent: { values: { query: 'no key' } } }),
        step({ id: 's3', turnEvent: 'not an object' }),
      ],
    })
    const [first, second, third] = result!.thinkingSteps!
    expect(first.turnEvent!.key).toHaveLength(64)
    expect(Object.keys(first.turnEvent!.values!)).toHaveLength(8)
    expect(first.turnEvent!.values!.k0).toHaveLength(64)
    expect(second).not.toHaveProperty('turnEvent')
    expect(third).not.toHaveProperty('turnEvent')
  })

  it('keeps a note the person added in full, and lets go of it after the other status steps', () => {
    const text = 'n'.repeat(2_000)
    const note = step({ id: 'steer:1', kind: 'status', slot: 'steer', turnEvent: { key: 'status.steer.applied', values: { text, round: '2' } } })
    const others = Array.from({ length: MAX_THINKING_STEPS }, (_, i) => step({ id: `s${i}`, kind: 'status' }))
    const { thinkingSteps } = sanitizeProvenance({ thinkingSteps: [note, ...others] })!
    expect(thinkingSteps).toHaveLength(MAX_THINKING_STEPS)
    expect(thinkingSteps![0].turnEvent!.values).toEqual({ text, round: '2' })
  })
})

describe('the retrieval ledger survives storage', () => {
  const wireLedger = [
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
  ]

  it('keeps a bounded ledger on the way in', () => {
    expect(sanitizeProvenance({ retrievalLedger: wireLedger })?.retrievalLedger).toEqual([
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
    ])
  })
})

describe('the answer duration survives storage', () => {
  it('keeps a plausible duration, rounded to whole milliseconds', () => {
    expect(sanitizeProvenance({ answerDurationMs: 12_400.6 })).toEqual({ answerDurationMs: 12_401 })
  })

  it('drops a duration that is not one', () => {
    for (const answerDurationMs of [0, -5, Number.NaN, '12000', 30 * 24 * 60 * 60 * 1000]) {
      expect(sanitizeProvenance({ answerDurationMs })).toBeNull()
    }
  })
})
