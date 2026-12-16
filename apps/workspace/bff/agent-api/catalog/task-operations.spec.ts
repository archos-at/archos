/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import type { OperationInput } from '../dispatch'
import { agentWritesOf, isOnDoor } from '../exposure'
import { routeCall } from '../variants'
import { routeNamesOfRow, variantKeyOfRoute } from './merged-routes'
import { skillChange, skillGet, taskChange, taskGet } from './task-operations'

const PROJECT = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'

type Given = OperationInput & { readonly act?: string; readonly view?: string }

function routed(op: Parameters<typeof routeCall>[0], input: Given) {
  const call = routeCall(op, input)
  if ('refusal' in call) throw new Error(call.refusal)
  return { name: call.op.name, input: call.input, variant: call.variant }
}

describe('the task and skill operations run one route per call', () => {
  it('reads one task by default, so an old task-get call still reads one', () => {
    expect(routed(taskGet, { params: { id: PROJECT, taskId: 't1' } })).toEqual({
      name: 'task-get',
      input: { params: { id: PROJECT, taskId: 't1' } },
      variant: 'one',
    })
    expect(routed(taskGet, { view: 'runs', params: { id: PROJECT } }).name).toBe('project-task-run-list')
    expect(routed(taskGet, { view: 'run', params: { id: PROJECT, runId: 'r1' } }).name).toBe('task-run-get')
  })

  it('hands work over through task-delegate, without the act', () => {
    const body = { kind: 'document', goal: 'Baubeschreibung entwerfen' }
    expect(routed(taskChange, { act: 'delegate', params: { id: PROJECT }, body })).toEqual({
      name: 'task-delegate',
      input: { params: { id: PROJECT }, body },
      variant: 'delegate',
    })
  })

  it('reads one skill by default, so the door’s own skill read keeps working', () => {
    expect(routed(skillGet, { params: { name: 'stair-check' } }).name).toBe('skill-get')
    expect(routed(skillGet, { view: 'search', query: { query: 'Stiegen' } }).name).toBe('skill-search')
  })

  it('refuses a task-change or skill-change without an act, naming the acts', () => {
    expect(routeCall(taskChange, { params: { id: PROJECT } })).toEqual({
      refusal: expect.stringContaining('needs act: one of delegate, create, update, delete, run'),
    })
    expect(routeCall(skillChange, {})).toEqual({ refusal: expect.stringContaining('needs act: one of create, update, delete') })
  })
})

describe('a task or skill variant keeps the row of its route', () => {
  it('keeps task-delegate a direct write of the in-product agent, under its variant row', () => {
    expect(variantKeyOfRoute('task-delegate')).toBe('task-change#delegate')
    expect(routeNamesOfRow('task-change#delegate')).toEqual(['task-delegate'])
    expect(agentWritesOf('task-delegate')).toBe('direct')
  })

  it('offers skill-get and skill-change, while their withheld routes stay off the door', () => {
    expect(isOnDoor('skill-get')).toBe(true)
    expect(isOnDoor('skill-change')).toBe(true)
    expect(isOnDoor('skill-review')).toBe(false)
    expect(isOnDoor('skill-curated-set-enabled')).toBe(false)
  })
})
