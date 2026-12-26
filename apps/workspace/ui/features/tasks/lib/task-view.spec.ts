// @vitest-environment node
import { describe, expect, test } from 'vitest'
import {
  bucketFor,
  filterCounts,
  groupByRecency,
  matchesFilter,
  filedDocumentHref,
  taskThreadHref,
  type TaskRunView,
} from './task-view'

describe('where a run leads', () => {
  const row = (overrides: Partial<TaskRunView> = {}): TaskRunView => ({
    id: 't1',
    kind: 'document',
    title: 'Aktenvermerk',
    goal: null,
    status: 'succeeded',
    review: null,
    reviewReason: null,
    filedDocumentId: null,
    conversationId: null,
    runMessageId: null,
    taskId: null,
    trigger: 'delegated',
    requesterUserId: 'user_anna',
    requesterName: 'Anna Berger',
    createdAt: '2026-09-15T08:00:00.000Z',
    finishedAt: null,
    error: null,
    ...overrides,
  })

  test('the filed document', () => {
    expect(filedDocumentHref('p1', row({ filedDocumentId: 'doc-9' }))).toBe('/app/projects/p1/files?doc=doc-9')
    expect(filedDocumentHref('p1', row({}))).toBeNull()
  })

  test('a run with no message of its own still opens the thread it wrote into', () => {
    expect(taskThreadHref('p1', row({ conversationId: 'conv-1' }))).toBe('/app/projects/p1/chat?session=conv-1')
  })

  test('a run with its own message opens the thread AT that message', () => {
    expect(taskThreadHref('p1', row({ id: 'run-7', conversationId: 'conv-1', runMessageId: 'msg-7' }))).toBe(
      '/app/projects/p1/chat?session=conv-1&run=run-7#message-msg-7',
    )
  })
})

describe('task filters', () => {
  const at = (overrides: Partial<TaskRunView>): TaskRunView => ({
    id: 'x',
    kind: 'document',
    title: 't',
    goal: null,
    status: 'succeeded',
    review: null,
    reviewReason: null,
    filedDocumentId: null,
    conversationId: null,
    runMessageId: null,
    taskId: null,
    trigger: 'delegated',
    requesterUserId: 'u',
    requesterName: null,
    createdAt: '2026-09-15T08:00:00.000Z',
    finishedAt: null,
    error: null,
    ...overrides,
  })

  const approval = { state: 'open', format: 'excel', approverUserId: 'u', approverName: null, folder: null } as const

  test('waiting is a run with an open question or a result to approve, and it is not also active', () => {
    expect(matchesFilter(at({ status: 'waiting' }), 'waiting')).toBe(true)
    expect(matchesFilter(at({ status: 'waiting' }), 'active')).toBe(false)
    expect(matchesFilter(at({ approval }), 'waiting')).toBe(true)
    expect(matchesFilter(at({ approval: { ...approval, state: 'filed' } }), 'waiting')).toBe(false)
    expect(matchesFilter(at({ status: 'succeeded' }), 'waiting')).toBe(false)
    expect(matchesFilter(at({ status: 'running' }), 'waiting')).toBe(false)
  })

  test('failed covers a broken run AND a submission that never reached the agent', () => {
    expect(matchesFilter(at({ status: 'failed' }), 'failed')).toBe(true)
    expect(matchesFilter(at({ status: 'error' }), 'failed')).toBe(true)
  })

  test('a deliberate stop is not a failure and does not pad the failure list', () => {
    for (const status of ['interrupted', 'skipped'] as const) {
      expect(matchesFilter(at({ status }), 'failed')).toBe(false)
      expect(matchesFilter(at({ status }), 'active')).toBe(false)
      expect(matchesFilter(at({ status }), 'waiting')).toBe(false)
      expect(matchesFilter(at({ status }), 'all')).toBe(true)
    }
  })

  test('the counts are what each chip would show, zeros included', () => {
    const counts = filterCounts([
      at({ id: '1', status: 'running' }),
      at({ id: '2', status: 'succeeded', review: null }),
      at({ id: '3', approval }),
    ])
    expect(counts).toEqual({ all: 3, active: 1, waiting: 1, failed: 0 })
  })
})

describe('groupByRecency', () => {
  const now = new Date('2026-09-15T14:00:00.000Z')
  const at = (id: string, createdAt: string): TaskRunView => ({
    id,
    kind: 'document',
    title: id,
    goal: null,
    status: 'succeeded',
    review: null,
    reviewReason: null,
    filedDocumentId: null,
    conversationId: null,
    runMessageId: null,
    taskId: null,
    trigger: 'delegated',
    requesterUserId: 'u',
    requesterName: null,
    createdAt,
    finishedAt: null,
    error: null,
  })

  test('buckets by local calendar day, not by a 24-hour subtraction', () => {
    const today = new Date(now)
    today.setHours(1, 0, 0, 0)
    const yesterday = new Date(now)
    yesterday.setDate(yesterday.getDate() - 1)
    yesterday.setHours(23, 0, 0, 0)

    expect(bucketFor(today.toISOString(), now)).toBe('today')
    expect(bucketFor(yesterday.toISOString(), now)).toBe('yesterday')
  })

  test('keeps the newest bucket first and drops the empty ones', () => {
    const older = new Date(now)
    older.setDate(older.getDate() - 20)
    const groups = groupByRecency([at('a', now.toISOString()), at('b', older.toISOString())], now)
    expect(groups.map((group) => group.bucket)).toEqual(['today', 'earlier'])
  })

  test('order inside a bucket is the order the server sent — no second opinion', () => {
    const [group] = groupByRecency(
      [at('a', now.toISOString()), at('b', now.toISOString())],
      now,
    )
    expect(group.tasks.map((task) => task.id)).toEqual(['a', 'b'])
  })
})
