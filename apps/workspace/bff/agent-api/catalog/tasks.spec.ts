import { describe, expect, it } from 'vitest'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { EXPOSURE, type Exposure } from '../exposure.config'
import { isPinnedForAgent, agentWritesOf } from '../exposure'
import { findOperation } from './index'
import { tasksOperations } from './tasks'

const delegate = tasksOperations.find((op) => op.name === 'task-delegate')
const exposure = (name: string) => (EXPOSURE as Readonly<Record<string, Exposure>>)[name]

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
    expect(exposure('task-delegate')).toMatchObject({ external: true, agent: true, agentWrites: 'direct' })
    expect(exposure('task-delegate').reason?.length ?? 0).toBeGreaterThan(30)
  })

  it('no longer reaches the agent through its old native tool name', () => {
    expect(exposure('task-create')).toMatchObject({ external: true, agent: false })
    expect(isPinnedForAgent('task-create')).toBe(false)
  })
})
