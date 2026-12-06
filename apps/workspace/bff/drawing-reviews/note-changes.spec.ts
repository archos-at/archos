import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ getDb: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn(async () => ({ id: 'doc-a' })) }))
vi.mock('@/lib/documents/may-open', () => ({ mayOpenDocument: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/annotations/annotation-access', () => ({ requireWritableDocument: vi.fn() }))
vi.mock('@/lib/annotations/annotation-events', () => ({ announce: vi.fn() }))
vi.mock('@/lib/annotations/attention', () => ({ onMarkNudged: vi.fn(), onMarksSentDone: vi.fn() }))
vi.mock('@/lib/annotations/repository', () => ({ findDocumentAnnotation: vi.fn(), listDocumentAnnotations: vi.fn() }))
vi.mock('./repository', () => ({
  findReview: vi.fn(),
  insertNotes: vi.fn(),
  insertReview: vi.fn(),
  markSent: vi.fn(),
  readPreviousVisit: vi.fn(),
  recordResponse: vi.fn(),
  recordVisit: vi.fn(),
  updateReview: vi.fn(),
}))

import { listDocumentAnnotations, type AnnotationRecord } from '@/lib/annotations/repository'
import type { AuthorizedSession } from '@/lib/auth/types'
import { insertNotes } from './repository'
import { noteChanges } from './service'

const SESSION = { userId: 'jakob', organizationId: 'org-1' } as AuthorizedSession
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const change = (n: number, guard: 'level' | 'dimension' | 'fire_rating' | null = null) =>
  ({ id: ID(n), kind: 'change', change: { revision: 5, guard, kind: 'value', area: 'Unit 4', before: null, after: null } }) as AnnotationRecord

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listDocumentAnnotations).mockResolvedValue([change(1), change(2, 'fire_rating'), change(3), change(4)])
  vi.mocked(insertNotes).mockImplementation(async (_org, _doc, _person, ids) => ({
    noted: [...ids],
    bulkNote: { id: 'bulk-1', personId: 'jakob', groupedBy: 'area', label: 'Unit 4', noted: ids.length, skipped: 1, notedAt: new Date('2027-01-13T09:00:00Z') } as never,
  }))
})

describe('noting changes in bulk (v21)', () => {
  it('skips a change to a fire rating, a level or a dimension, and keeps the rest as one bulk note named by its area', async () => {
    const result = await noteChanges(SESSION, 'doc-a', {
      annotationIds: [ID(1), ID(2), ID(3), ID(4)],
      bulk: true,
      group: { by: 'area', label: 'Unit 4' },
    })

    expect(result.needsALook).toEqual([ID(2)])
    expect(result.noted).toEqual([ID(1), ID(3), ID(4)])
    expect(vi.mocked(insertNotes).mock.calls[0][5]).toEqual({ groupedBy: 'area', label: 'Unit 4', skipped: 1 })
    expect(result.bulkNote).toMatchObject({ groupedBy: 'area', label: 'Unit 4', noted: 3, skipped: 1 })
  })

  it('notes a guarded change when the person notes it on its own', async () => {
    const result = await noteChanges(SESSION, 'doc-a', { annotationIds: [ID(2)] })

    expect(result.noted).toEqual([ID(2)])
    expect(vi.mocked(insertNotes).mock.calls[0][5]).toBeNull()
  })
})
