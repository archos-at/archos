// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { destructiveWhen } from '../operation'
import { DELEGATABLE_TASK_KINDS } from '@/lib/tasks/task-vocabulary'
import { findOperation } from './index'
import { taskChange } from './task-operations'
import { tasksOperations } from './tasks'

const delegate = tasksOperations.find((op) => op.name === 'task-delegate')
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
})

describe('what task-change tells an agent before it acts', () => {
  it('marks only deleting a task or a template and stopping a run destructive, so a rename, a due date, a pause or a pin needs no yes', () => {
    expect(destructiveWhen(taskChange, Object.keys(taskChange.variants))).toBe('act: delete, run-cancel, template-delete')
    expect(taskChange.description).toContain('Only `delete`, `template-delete` and `run-cancel` destroy anything')
  })

  it('names every kind a person can delegate, and points other work at act: create', () => {
    for (const kind of DELEGATABLE_TASK_KINDS.filter((kind) => kind !== 'revision')) expect(delegate!.description).toContain(`\`${kind}\``)
    expect(delegate!.description).toContain('`act: create`')
    expect(taskChange.description).toContain('Any other work is `create`')
  })
})
