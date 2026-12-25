/**
 * @vitest-environment node
 *
 * The SQL (which conversations are open to the block, the status set, the
 * order) is proved against real Postgres in `memory-restricted.integration.spec.ts`;
 * this holds the boundary: bounded, and raw column values coerced.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getDb: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({ conversationOpenToProjectReaders: () => ({}) }))

import type { DbExecutor } from '@/lib/db/executor'
import { listRecentDecidedProposals } from './proposal-decision-rows'

function executorReturning(rows: unknown[], modelChanges: unknown[] = []) {
  const limit = vi.fn(async () => rows)
  const chain: Record<string, unknown> = {
    limit,
    then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(modelChanges).then(resolve, reject),
  }
  for (const method of ['select', 'from', 'innerJoin', 'leftJoin', 'where', 'orderBy']) chain[method] = vi.fn(() => chain)
  return { db: chain as unknown as DbExecutor, limit }
}

const windowRow = (guid: string) => ({ guid, type: 'Window', parameter: 'sillHeight', before: 0.8, after: 0.9 })

describe('listRecentDecidedProposals', () => {
  it('asks for at most `limit` rows', async () => {
    const { db, limit } = executorReturning([])
    await listRecentDecidedProposals('proj-1', 'org-1', 40, db)
    expect(limit).toHaveBeenCalledWith(40)
  })

  it('coerces the raw columns and drops a row that is not a decision', async () => {
    const { db } = executorReturning([
      { id: 'a', kind: 'memory', status: 'applied', payload: { content: 'x' }, decidedAt: '2026-09-02T09:00:00Z' },
      { id: 'b', kind: 'memory', status: 'failed', payload: {}, decidedAt: '2026-09-02T09:00:00Z' },
      { id: 'c', kind: 'memory', status: 'proposed', payload: {}, decidedAt: null },
      { id: 'd', kind: 'memory', status: 'dismissed', payload: {}, decidedAt: null },
    ])
    const rows = await listRecentDecidedProposals('proj-1', 'org-1', 40, db)
    expect(rows).toHaveLength(1)
    expect(rows[0].decidedAt).toBeInstanceOf(Date)
    expect(rows[0].decidedAt.toISOString()).toBe('2026-09-02T09:00:00.000Z')
    expect(rows[0]).toMatchObject({ id: 'a', status: 'applied', kind: 'memory' })
  })

  it('counts the elements an applied model change wrote, without those the person left out, and takes its first take back', async () => {
    const applied = (changeId: string) => ({
      kind: 'operation',
      status: 'applied',
      payload: { operation: 'cad-change-apply', input: { params: { changeId } } },
      decidedAt: '2026-12-24T08:18:00Z',
    })
    const { db } = executorReturning(
      [{ id: 'kept', ...applied('c-kept') }, { id: 'undone', ...applied('c-undone') }, { id: 'gone', ...applied('c-gone') }],
      [
        { id: 'c-kept', changes: ['A', 'B', 'C'].map(windowRow), leftOutRows: [windowRow('C')], takenBackAt: null, takeBackMadeAt: null },
        { id: 'c-undone', changes: [windowRow('A')], leftOutRows: [], takenBackAt: '2026-12-24T09:30:00Z', takeBackMadeAt: '2026-12-24T09:29:00Z' },
        { id: 'c-undone', changes: [windowRow('A')], leftOutRows: [], takenBackAt: null, takeBackMadeAt: '2026-12-24T09:20:00Z' },
      ],
    )
    const rows = await listRecentDecidedProposals('proj-1', 'org-1', 40, db)
    expect(rows.map((row) => [row.id, row.modelChange])).toEqual([
      ['kept', { elements: 2, takenBackAt: null }],
      ['undone', { elements: 1, takenBackAt: new Date('2026-12-24T09:20:00Z') }],
      ['gone', null],
    ])
  })
})
