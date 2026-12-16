import { describe, expect, it } from 'vitest'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import type { Exposure } from '../exposure.config'
import { agentWritesOf, exposureOf, isPinnedForAgent } from '../exposure'
import { findOperation } from './index'
import { tasksOperations } from './tasks'

const delegate = tasksOperations.find((op) => op.name === 'task-delegate')
const exposure = (name: string) => exposureOf(name) as Exposure

describe('the task-delegate operation', () => {
  it('is a project-scoped POST, gated on task automation, served from its route', async () => {
    expect(delegate).toMatchObject({
      method: 'POST',
      path: '/api/projects/[id]/tasks/delegate',
      feature: FEATURE_FLAGS.taskAutomation,
    })
    const route = await delegate!.load()
    expect(typeof route.POST).toBe('function')
    expect(findOperation('task-delegate')).toBe(delegate)
  })

  it('takes the kind, goal and schedule in its body, and nothing else', () => {
    const body = delegate!.body!
    expect(body.safeParse({ kind: 'submission_check', goal: 'Prüf das' }).success).toBe(true)
    expect(body.safeParse({ kind: 'einreichcheck', goal: 'Prüf das' })).toMatchObject({
      success: true,
      data: { kind: 'submission_check' },
    })
    expect(body.safeParse({ kind: 'deep-research', goal: 'Prüf das' }).success).toBe(false)
    expect(body.safeParse({ kind: 'document', goal: '   ' }).success).toBe(false)
    expect(body.safeParse({ kind: 'document', goal: 'x', projectId: 'p' }).success).toBe(false)
  })

  it('reaches the in-product agent through the door as a direct write, with its reason', () => {
    expect(isPinnedForAgent('task-delegate')).toBe(false)
    expect(agentWritesOf('task-delegate')).toBe('direct')
    expect(exposure('task-delegate')).toEqual({ agentWrites: 'direct', reason: expect.any(String) })
    expect(exposure('task-delegate').reason?.length ?? 0).toBeGreaterThan(30)
  })

  it('offers the form’s task creation to every client, a turn’s as a card the person accepts', () => {
    expect(exposure('task-create')).toEqual({})
    expect(agentWritesOf('task-create')).toBe('propose')
    expect(isPinnedForAgent('task-create')).toBe(false)
  })
})
