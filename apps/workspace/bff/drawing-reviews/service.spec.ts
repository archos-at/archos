/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getDb: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn(async () => ({ id: 'doc-a' })) }))
vi.mock('@/lib/documents/may-open', () => ({ mayOpenDocument: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/annotations/annotation-access', () => ({ requireWritableDocument: vi.fn(async () => ({ id: 'doc-a' })) }))
vi.mock('@/lib/annotations/annotation-events', () => ({ announce: vi.fn() }))
vi.mock('@/lib/annotations/attention', () => ({ onMarkNudged: vi.fn(), onMarksSentDone: vi.fn() }))
vi.mock('@/lib/annotations/site-photo-evidence', () => ({ sitePhotosOfMarks: vi.fn(async () => new Map()) }))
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

import { onMarkNudged } from '@/lib/annotations/attention'
import { findDocumentAnnotation, type AnnotationRecord } from '@/lib/annotations/repository'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findReview, recordResponse, updateReview } from './repository'
import { changeReview, remindHolder, respondToReview } from './service'

const session = (featureFlags: string[]) => ({ userId: 'jakob', organizationId: 'org-1', featureFlags }) as unknown as AuthorizedSession

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.mocked(findReview).mockResolvedValue(null)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('a sheet with no open review round', () => {
  it('refuses a change by saying there is no open round, and to start one first', async () => {
    const change = changeReview(session(['review-invites']), 'doc-a', { close: true })
    await expect(change).rejects.toBeInstanceOf(NotFoundError)
    await expect(change).rejects.toThrow('This sheet has no open review round to change. Start a round on it first.')
    expect(updateReview).not.toHaveBeenCalled()
  })

  it('says starting one needs review-invites where the office does not hold it', async () => {
    const change = changeReview(session([]), 'doc-a', { dueOn: '2027-01-15' })
    await expect(change).rejects.toThrow(
      'This sheet has no open review round to change. Starting one needs the review-invites feature, which is not switched on for this organization.',
    )
  })

  it('refuses a response the same way, and records none', async () => {
    const respond = respondToReview(session(['review-invites']), 'doc-a', { response: 'no_comments' })
    await expect(respond).rejects.toThrow('This sheet has no open review round to respond to.')
    expect(recordResponse).not.toHaveBeenCalled()
  })
})

describe('reminding who holds an item', () => {
  const heldBy = (assigneeUserId: string) =>
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ id: 'ann-1', number: 4, status: 'open', kind: 'defect', assigneeUserId, sentAt: null, body: 'Bearing missing', title: null, dueOn: null } as unknown as AnnotationRecord)

  it('reminds a colleague, and refuses a guest rather than claim they were told', async () => {
    heldBy('anna')
    await expect(remindHolder(session([]), 'doc-a', 'ann-1')).resolves.toEqual({ reminded: 'anna' })
    expect(onMarkNudged).toHaveBeenCalledTimes(1)

    heldBy('guest_max')
    await expect(remindHolder(session([]), 'doc-a', 'ann-1')).rejects.toMatchObject({ status: 409, details: { reason: 'holder-is-a-guest' } })
    expect(onMarkNudged).toHaveBeenCalledTimes(1)
  })
})
