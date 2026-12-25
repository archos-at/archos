// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { LEGACY_AGENT_KIND } from '@/lib/legacy-agent-kind'
import { fromOperationResult } from './discovery-results'
import { RECORDS_META_KEY } from './records-meta'
import { MAX_EVIDENCE_CHARS, evidenceOf } from './evidence-record'
import type { AgentOperation } from './operation'

const op = { name: 'comment-list', method: 'GET', path: '/api/x', query: z.object({}) } as unknown as AgentOperation
const mine = { authoredBy: 'user', text: 'Schnitt prüfen' }

describe('the evidence record of a catalog answer', () => {
  it('is the answer without what an agent wrote, for every client', () => {
    const body = {
      total: 4,
      items: [mine, { authoredBy: 'agent', text: 'a' }, { authorKind: LEGACY_AGENT_KIND, text: 'b' }, { role: 'assistant', text: 'c' }],
      latest: { authorKind: 'Agent', text: 'd' },
    }
    const answer = fromOperationResult(op, { ok: true, status: 200, body })
    expect(answer._meta?.[RECORDS_META_KEY]).toEqual({ evidence: JSON.stringify({ total: 4, items: [mine] }) })
  })

  it('is the page of an outside service’s answer that was read, unless the service says it did not work', () => {
    const call = { ...op, name: 'connector-call', outsideAnswer: (body: unknown) => body } as unknown as AgentOperation
    const evidenceOn = (page: number, failed = false) => {
      const text = `${'first\n'.repeat(5_500)}${'second\n'.repeat(1_000)}`
      const body = { from: 'Notion', tool: 'fetch', text, failed, cut: false }
      const answer = fromOperationResult(call, { ok: true, status: 200, body }, { idempotencyKey: 'k1' }, null, { page })
      return (answer._meta?.[RECORDS_META_KEY] as { evidence?: string } | undefined)?.evidence
    }
    expect(evidenceOn(1)).toContain('> first')
    expect(evidenceOn(1)).toHaveLength(MAX_EVIDENCE_CHARS)
    expect(evidenceOn(2)).toContain('> second')
    expect(evidenceOn(1, true)).toBeUndefined()
  })

  it('is absent where nothing a person or the office wrote is left', () => {
    for (const body of [{ role: 'assistant', text: 'a' }, [{ authoredBy: 'agent' }], {}, 'text', null]) {
      expect(evidenceOf(body)).toBeUndefined()
    }
  })

  it('says that a list was read and is empty', () => {
    expect(evidenceOf([])).toBe('[]')
    expect(evidenceOf({ items: [] })).toBe('{"items":[]}')
  })

  it('is no longer than the answer check reads', () => {
    expect(evidenceOf({ text: 'a'.repeat(MAX_EVIDENCE_CHARS * 2) })).toHaveLength(MAX_EVIDENCE_CHARS)
  })
})
