/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { findOperation } from '@/lib/agent-api/catalog'
import { EXPOSURE } from '@/lib/agent-api/exposure.config'
import { callDecision } from '@/lib/agent-api/policy'
import { AGENT_KIND } from '@/lib/agent-kind'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { createAnnotationBatchRequestSchema, MAX_ANNOTATIONS_PER_BATCH } from './batch-wire'

const DOOR = { page: 1, shape: 'region', x: 0.1, y: 0.2, w: 0.05, h: 0.05, kind: 'defect', body: 'Door 1 of 2', finding: 'deviation' }
const GROUP = '0b6f3c1e-1d2a-4f5b-9c8d-7e6f5a4b3c2d'

const problems = (input: unknown) => {
  const parsed = createAnnotationBatchRequestSchema.safeParse(input)
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message)
}

describe('the batch of annotations', () => {
  it('takes points and regions, findings among them, up to its cap', () => {
    expect(problems({ annotations: [DOOR, { ...DOOR, shape: 'point', w: null, h: null, finding: null, kind: 'hint' }] })).toEqual([])
    expect(problems({ annotations: Array.from({ length: MAX_ANNOTATIONS_PER_BATCH }, () => DOOR) })).toEqual([])
    expect(problems({ annotations: Array.from({ length: MAX_ANNOTATIONS_PER_BATCH + 1 }, () => DOOR) })).not.toEqual([])
    expect(problems({ annotations: [] })).not.toEqual([])
  })

  it('holds each place to the rules of one annotation', () => {
    expect(problems({ annotations: [{ ...DOOR, w: 0.95 }] })).toContain('a region stays on its page')
    expect(problems({ annotations: [{ ...DOOR, shape: 'point', finding: 'not_read', w: null, h: null }] })).toContain(
      'an area not read is a region'
    )
    expect(problems({ annotations: [{ ...DOOR, shape: 'line' }] })).not.toEqual([])
    expect(problems({ annotations: [{ ...DOOR, mentions: [] }] })).not.toEqual([])
  })

  it('puts a shared group only over findings, and never beside a group of their own', () => {
    expect(problems({ findingGroupId: GROUP, annotations: [DOOR, DOOR] })).toEqual([])
    expect(problems({ findingGroupId: GROUP, annotations: [{ ...DOOR, finding: null }] })).toContain(
      'a shared group goes with a finding on every annotation'
    )
    expect(
      problems({ findingGroupId: GROUP, annotations: [{ ...DOOR, findingGroupId: '1c7f4d2f-2e3b-4a6c-8d9e-8f7a6b5c4d3e' }] })
    ).toContain('a shared group or one of its own, not both')
  })

  it('is one operation for a person, an outside agent and the agent, whose call is a proposal the person accepts', () => {
    const operation = findOperation('annotation-batch-create')
    expect(operation).toMatchObject({ method: 'POST', path: '/api/documents/[id]/annotations/batch' })
    expect(EXPOSURE['annotation-batch-create']).toMatchObject({ external: true, agent: true })
    const session = { userId: 'user_1', organizationId: 'org_1' } as AgentPrincipal['session']
    const agent: AgentPrincipal = { actor: AGENT_KIND, session, clientId: null, scopes: [] }
    const outside: AgentPrincipal = { actor: 'external_agent', session, clientId: 'c', scopes: [] }
    expect(callDecision(agent, operation!)).toBe('propose')
    expect(callDecision(outside, operation!)).toBe('run')
  })
})
