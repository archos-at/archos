/**
 * @vitest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { CORE_WORKFLOWS, type CoreWorkflowStep } from './core-workflows'
import { searchOperations } from './discovery'
import { guideText } from './door'
import { isRouteOfferedTo } from './exposure'
import { isMerged } from './operation'
import { findVisibleBackendOperation, findVisibleOperation, isOnDoor, visibleVariants } from './policy'
import type { AgentPrincipal } from './principal'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'

const session = {
  userId: 'user_eval',
  email: 'eval@example.test',
  name: 'Eval',
  accessToken: '',
  organizationId: 'org_eval',
  organizationMembershipId: 'om_eval',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
const flagged: AgentPrincipal = { ...agent, session: { ...session, featureFlags: [...REGISTRY_FLAG_SLUGS] } }

const MAX_STEPS = 6

function topNames(query: string): string[] {
  const result = searchOperations({ principal: flagged }, { query, limit: 3 })
  return ((result.structuredContent as { operations: { name: string }[] }).operations ?? []).map((op) => op.name)
}

function stepKey(step: CoreWorkflowStep): string {
  return step.value === undefined ? step.operation : `${step.operation}#${step.value}`
}

const STEPS = CORE_WORKFLOWS.flatMap((workflow) => workflow.steps.map((step) => [workflow.name, stepKey(step), step] as const))

function offeredValue(step: CoreWorkflowStep): string | undefined {
  if (findVisibleBackendOperation(flagged, step.operation)) return step.value === undefined ? step.operation : undefined
  const op = findVisibleOperation(flagged, step.operation)
  if (!op) return undefined
  if (!isMerged(op)) return step.value === undefined ? op.name : undefined
  if (step.value !== undefined && step.value === op.defaultValue) return undefined
  const value = step.value ?? op.defaultValue
  if (value === undefined || !visibleVariants(flagged, op).includes(value)) return undefined
  return isRouteOfferedTo('person', `${op.name}#${value}`) ? `${op.name}#${value}` : undefined
}

describe('the core workflows an outside agent runs', () => {
  beforeAll(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
  afterAll(() => vi.unstubAllEnvs())

  it.each(CORE_WORKFLOWS)('$name takes at most six steps, none of them twice', (workflow) => {
    expect(workflow.steps.length).toBeGreaterThan(0)
    expect(workflow.steps.length).toBeLessThanOrEqual(MAX_STEPS)
    const keys = workflow.steps.map(stepKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it.each(STEPS)('%s: %s is offered on the office door to an outside agent', (_, __, step) => {
    expect(isOnDoor(step.operation, 'office')).toBe(true)
    expect(offeredValue(step)).toBeDefined()
  })

  it.each(STEPS)('%s: %s is found by its ask in the first three', (_, __, step) => {
    expect(topNames(step.ask)).toContain(step.operation)
  })

  it.each([
    'Kopier die Seite Vision aus Notion hier herüber',
    'Nimm die Datei aus Notion und klon sie ins Projekt',
    'copy a page from Notion',
    'upload Notion page',
    'Notion',
  ])('answers „%s“ with the call that makes a page, not a file and not a copy of a page here', (query) => {
    const { operations } = searchOperations({ principal: flagged }, { query, limit: 1 }).structuredContent as { operations: { name: string; input: string }[] }
    expect(operations.map(({ name, input }) => [name, input.split(',')[0]])).toEqual([['document-upload', 'as: page']])
  })

  it('lists every workflow in the guide an outside agent reads, its operations in order', () => {
    const guide = guideText()
    for (const workflow of CORE_WORKFLOWS) {
      const line = guide.split('\n').find((text) => text.startsWith(`- ${workflow.goal}`))
      expect(line, workflow.name).toBeDefined()
      const named = [...(line ?? '').matchAll(/`([a-z][a-z0-9-]*)`/g)].map((match) => match[1])
      expect(named).toEqual(workflow.steps.map((step) => step.operation))
    }
  })

  describe('in the guide of an office without the review flags', () => {
    const office: AgentPrincipal = {
      ...agent,
      session: { ...session, featureFlags: REGISTRY_FLAG_SLUGS.filter((flag) => flag !== 'review-invites' && flag !== 'review-meetings') },
    }

    it('leaves out the review round it may not run, and keeps the rest', () => {
      const review = CORE_WORKFLOWS.find((workflow) => workflow.name === 'review-round-with-meeting')
      expect(review).toBeDefined()
      const guide = guideText(office)
      expect(guide).not.toContain(`- ${review?.goal}`)
      expect(guide).not.toContain('`act: start`')
      for (const workflow of CORE_WORKFLOWS.filter((candidate) => candidate !== review)) expect(guide, workflow.name).toContain(`- ${workflow.goal}`)
      expect(guideText(flagged)).toContain(`- ${review?.goal}`)
    })
  })
})
