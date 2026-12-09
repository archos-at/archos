/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./declaration', () => ({ readAgainPlans: vi.fn(), declareDocuments: vi.fn().mockResolvedValue([]) }))
vi.mock('../documents/repository/ingest-state', () => ({ organizationsOfDocuments: vi.fn(), listDeclarableDocuments: vi.fn() }))
vi.mock('../budgets/ingest-allowance', () => ({ ingestAllowanceSpent: vi.fn().mockResolvedValue(false) }))

import type { Document } from '@/lib/db/schema/documents'
import { makeDocument } from '@/test-utils/db-fixtures'
import { ingestAllowanceSpent } from '../budgets/ingest-allowance'
import { getTenantContext } from '../db/tenant-context'
import { listDeclarableDocuments, organizationsOfDocuments, type DeclarableDocument } from '../documents/repository/ingest-state'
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

function rowsNow(status: Document['status']): void {
  vi.mocked(listDeclarableDocuments).mockImplementation(async (_organizationId, ids) =>
    ids.map(
      (id): DeclarableDocument => ({
        document: makeDocument({ id, status }),
        inTheBin: false,
        publishedFileId: null,
        publishedContentHash: null,
        digestFileId: null,
      })
    )
  )
}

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

  it('skips, and says why, a held document, one being read, one without a file and one the service only keeps', async () => {
    offices({ held: ONE, reading: ONE, gone: ONE, archived: ONE })
    plans({
      [ONE]: {
        held: { status: 'quarantined', way: 'quarantined' },
        reading: { status: 'processing', way: 'reads' },
        gone: { status: 'failed', way: 'no_file' },
        archived: { status: 'completed', way: 'kept' },
      },
    })

    const answers = await readDocumentsAgain(['held', 'reading', 'gone', 'archived'], { apply: true })

    expect(answers.map((answer) => [answer.id, answer.outcome, 'reason' in answer ? answer.reason : null])).toEqual([
      ['held', 'skipped', 'quarantined'],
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
      { id: 'held', outcome: 'skipped', organizationId: ONE, status: 'quarantined', reason: 'quarantined' },
    ])
    expect(declareDocuments).not.toHaveBeenCalled()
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
