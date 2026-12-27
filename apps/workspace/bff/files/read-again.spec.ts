/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./declaration', () => ({ readAgainPlans: vi.fn(), declareDocuments: vi.fn().mockResolvedValue([]) }))
vi.mock('../documents/repository/ingest-state', () => ({ organizationsOfDocuments: vi.fn(), listDeclarableDocuments: vi.fn() }))
vi.mock('../budgets/ingest-allowance', () => ({ ingestAllowanceSpent: vi.fn().mockResolvedValue(false) }))
vi.mock('../documents/repository', () => ({ markForRescreening: vi.fn().mockResolvedValue(true) }))
vi.mock('../documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))

import type { Document } from '@/lib/db/schema/documents'
import { makeDocument } from '@/test-utils/db-fixtures'
import { ingestAllowanceSpent } from '../budgets/ingest-allowance'
import { getTenantContext } from '../db/tenant-context'
import { markForRescreening } from '../documents/repository'
import { listDeclarableDocuments, organizationsOfDocuments, type DeclarableDocument } from '../documents/repository/ingest-state'
import { publishShelfChanged } from '../documents/shelf-live'
import { declareDocuments, readAgainPlans, type ReadAgainPlan } from './declaration'
import { readDocumentsAgain } from './read-again'

const ONE = 'org-1'
const TWO = 'org-2'

function offices(of: Record<string, string>): void {
  vi.mocked(organizationsOfDocuments).mockResolvedValue(new Map(Object.entries(of)))
}

function plans(byOffice: Record<string, Record<string, ReadAgainPlan>>): void {
  vi.mocked(readAgainPlans).mockImplementation(async (organizationId, ids) =>
    new Map(ids.flatMap((id) => (byOffice[organizationId]?.[id] ? [[id, byOffice[organizationId][id]] as const] : [])))
  )
}

function rowsOf(ids: readonly string[], facts: Partial<Document>): DeclarableDocument[] {
  return ids.map((id) => ({
    document: makeDocument({ id, ...facts }),
    inTheBin: false,
    publishedFileId: null,
    publishedContentHash: null,
    publishedByAgent: false,
    digestFileId: null,
  }))
}

function rowsNow(status: Document['status']): void {
  vi.mocked(listDeclarableDocuments).mockImplementation(async (_organizationId, ids) => rowsOf(ids, { status }))
}

const HELD = { status: 'quarantined', contentHash: 'sha256:held' } as const

const failedForGood: ReadAgainPlan = { status: 'failed', way: 'reads' }

beforeEach(() => {
  vi.clearAllMocks()
  rowsNow('pending')
})

describe('readDocumentsAgain', () => {
  it('declares each document to be read again in its own office, past a failure marked as one that would repeat, and answers its status now', async () => {
    offices({ a: ONE, b: TWO, c: ONE })
    plans({ [ONE]: { a: failedForGood, c: { status: 'completed', way: 'reads' } }, [TWO]: { b: failedForGood } })
    const seen: unknown[] = []
    vi.mocked(declareDocuments).mockImplementation(async () => {
      seen.push(getTenantContext())
      return []
    })

    const answers = await readDocumentsAgain(['a', 'b', 'c'], { apply: true })

    expect(answers).toEqual([
      { id: 'a', outcome: 'declared', organizationId: ONE, status: 'pending' },
      { id: 'b', outcome: 'declared', organizationId: TWO, status: 'pending' },
      { id: 'c', outcome: 'declared', organizationId: ONE, status: 'pending' },
    ])
    expect(vi.mocked(declareDocuments).mock.calls).toEqual([
      [ONE, ['a', 'c'], { readAgain: true, priority: 'bulk' }],
      [TWO, ['b'], { readAgain: true, priority: 'bulk' }],
    ])
    expect(seen).toEqual([
      { kind: 'tenant', organizationId: ONE, userId: null, systemReader: 'ingestion-recovery' },
      { kind: 'tenant', organizationId: TWO, userId: null, systemReader: 'ingestion-recovery' },
    ])
  })

  it('skips, and says why, one being read, one without a file and one the service only keeps', async () => {
    offices({ reading: ONE, gone: ONE, archived: ONE })
    plans({
      [ONE]: {
        reading: { status: 'processing', way: 'reads' },
        gone: { status: 'failed', way: 'no_file' },
        archived: { status: 'completed', way: 'kept' },
      },
    })

    const answers = await readDocumentsAgain(['reading', 'gone', 'archived'], { apply: true })

    expect(answers.map((answer) => [answer.id, answer.outcome, 'reason' in answer ? answer.reason : null])).toEqual([
      ['reading', 'skipped', 'being_read'],
      ['gone', 'skipped', 'no_file'],
      ['archived', 'skipped', 'kept'],
    ])
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(ingestAllowanceSpent).not.toHaveBeenCalled()
  })

  it('answers a document no office keeps as not found, each named document once, in the order named', async () => {
    offices({ a: ONE })
    plans({ [ONE]: { a: failedForGood } })

    const answers = await readDocumentsAgain(['missing', 'a', 'missing'], { apply: true })

    expect(answers.map((answer) => [answer.id, answer.outcome])).toEqual([
      ['missing', 'not_found'],
      ['a', 'declared'],
    ])
  })

  it('answers the same plan on a check and declares nothing', async () => {
    offices({ a: ONE, held: ONE })
    plans({ [ONE]: { a: failedForGood, held: { status: 'quarantined', way: 'quarantined' } } })

    const answers = await readDocumentsAgain(['a', 'held'], { apply: false })

    expect(answers).toEqual([
      { id: 'a', outcome: 'would_declare', organizationId: ONE, status: 'failed' },
      { id: 'held', outcome: 'would_recheck', organizationId: ONE, status: 'quarantined' },
    ])
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(markForRescreening).not.toHaveBeenCalled()
  })

  it('checks a held document again under the screening of today, never releasing it, and reads it once it passes', async () => {
    offices({ held: ONE, a: ONE })
    plans({ [ONE]: { held: { status: 'quarantined', way: 'quarantined' }, a: failedForGood } })
    vi.mocked(listDeclarableDocuments)
      .mockImplementationOnce(async (_organizationId, ids) => rowsOf(ids, HELD))
      .mockImplementationOnce(async (_organizationId, ids) => rowsOf(ids, { status: 'pending' }))

    const answers = await readDocumentsAgain(['held', 'a'], { apply: true })

    expect(answers).toEqual([
      { id: 'held', outcome: 'rechecking', organizationId: ONE, status: 'pending' },
      { id: 'a', outcome: 'declared', organizationId: ONE, status: 'pending' },
    ])
    expect(markForRescreening).toHaveBeenCalledWith('held', ONE, HELD.contentHash)
    expect(publishShelfChanged).toHaveBeenCalledTimes(1)
    expect(vi.mocked(declareDocuments).mock.calls).toEqual([[ONE, ['held', 'a'], { readAgain: true, priority: 'bulk' }]])
  })

  it('reads nothing of a held document that changed under it, and says so', async () => {
    offices({ held: ONE })
    plans({ [ONE]: { held: { status: 'quarantined', way: 'quarantined' } } })
    vi.mocked(listDeclarableDocuments).mockImplementationOnce(async (_organizationId, ids) => rowsOf(ids, HELD))
    vi.mocked(markForRescreening).mockResolvedValueOnce(false)

    const answers = await readDocumentsAgain(['held'], { apply: true })

    expect(answers).toEqual([{ id: 'held', outcome: 'skipped', organizationId: ONE, status: 'quarantined', reason: 'changed' }])
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(publishShelfChanged).not.toHaveBeenCalled()
  })

  it('reads nothing in an office whose allowance of the month is spent, and still reads in the others', async () => {
    offices({ a: ONE, b: TWO })
    plans({ [ONE]: { a: failedForGood }, [TWO]: { b: failedForGood } })
    vi.mocked(ingestAllowanceSpent).mockImplementation(async (organizationId) => organizationId === ONE)

    const answers = await readDocumentsAgain(['a', 'b'], { apply: true })

    expect(answers.map((answer) => [answer.id, answer.outcome, 'reason' in answer ? answer.reason : null])).toEqual([
      ['a', 'skipped', 'allowance_spent'],
      ['b', 'declared', null],
    ])
    expect(vi.mocked(declareDocuments).mock.calls.map(([organizationId]) => organizationId)).toEqual([TWO])
  })
})
