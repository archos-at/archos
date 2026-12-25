// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/tenant-context', () => ({
  withPlatformAccess: vi.fn(async (_reason: string, fn: () => Promise<unknown>) => fn()),
}))
vi.mock('@/lib/authz/platform', () => ({
  requirePlatformPermission: vi.fn(async () => undefined),
  getPlatformOrganizationId: vi.fn(async () => null),
}))
vi.mock('@/lib/audit/service', () => ({
  recordAuditEvent: vi.fn(async () => undefined),
}))
vi.mock('@/lib/cache', () => ({
  getCached: vi.fn(async (_key: string, _ttl: number, loader: () => Promise<unknown>) => loader()),
  invalidateCached: vi.fn(async () => undefined),
}))
vi.mock('@/lib/knowledge/embeddings', () => ({
  embedNote: vi.fn(async () => null),
  enrichForEmbedding: (content: string) => content,
}))
vi.mock('./repository', () => ({
  countLessonsByStatus: vi.fn(async () => ({})),
  listLessonsMissingEmbedding: vi.fn(async () => []),
  setLessonEmbedding: vi.fn(async () => undefined),
  listSemanticLessonCandidates: vi.fn(async () => []),
  reopenSkippedReport: vi.fn(async () => false),
  createLessonFromReport: vi.fn(),
  expireStaleCandidates: vi.fn(async () => []),
  flagIneffectiveActiveLessons: vi.fn(async () => []),
  retireQuietAddressedLessons: vi.fn(async () => []),
  findLiveLessonByContent: vi.fn(async () => null),
  getLesson: vi.fn(),
  linkReportToLesson: vi.fn(async () => true),
  listActiveLessonsForDigest: vi.fn(async () => []),
  listLessonEvents: vi.fn(async () => []),
  listLessonReports: vi.fn(async () => []),
  listLessons: vi.fn(async () => []),
  listLiveLessons: vi.fn(async () => []),
  listUnprocessedDownvotes: vi.fn(async () => []),
  recordSkippedReport: vi.fn(async () => undefined),
  updateLessonWithEvent: vi.fn(),
}))
vi.mock('./capacity-repository', () => ({
  evictActiveOverCapacity: vi.fn(async () => []),
  activateLessonWithCapacity: vi.fn(),
}))
vi.mock('./distill-client', () => ({
  distillReport: vi.fn(),
}))

import { getCached } from '@/lib/cache'
import { embedNote } from '@/lib/knowledge/embeddings'
import {
  createLessonFromReport,
  listSemanticLessonCandidates,
  getLesson,
  findLiveLessonByContent,
  flagIneffectiveActiveLessons,
  linkReportToLesson,
  listActiveLessonsForDigest,
  listUnprocessedDownvotes,
  recordSkippedReport,
  retireQuietAddressedLessons,
  updateLessonWithEvent,
} from './repository'
import { activateLessonWithCapacity, evictActiveOverCapacity } from './capacity-repository'
import { distillReport } from './distill-client'
import {
  buildPlatformLessonsInjection,
  DIGEST_MAX_CHARS,
  kickLessonDistillation,
  MAX_ACTIVE_LESSONS,
  resetLessonSweepStateForTests,
  updateLesson,
} from './service'
import type { DistillOutcome } from './types'

const LESSON_A = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const LESSON_B = '9b2f6c1a-7d3e-4c1b-8a55-1f0e2d3c4b5a'

const DOWNVOTE = {
  feedbackId: 'fb-1',
  organizationId: 'org_abc',
  reason: 'wrong_source',
  comment: 'Falsche Richtlinie zitiert.',
  question: 'Wie lang darf der Fluchtweg sein?',
  answer: 'Laut OIB 4 …',
  createdAt: new Date('2026-08-20T10:00:00Z'),
}

function outcome(overrides: Partial<DistillOutcome>): DistillOutcome {
  return {
    matchLessonId: null,
    lesson: null,
    canonicalSummary: 'Zusammenfassung.',
    category: 'wrong_source',
    generalizable: true,
    auditPassed: true,
    error: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  resetLessonSweepStateForTests()
})

describe('kickLessonDistillation', () => {
  it('links a matched report to the existing lesson and never creates one', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(outcome({ matchLessonId: 'lesson-1' }))

    await kickLessonDistillation()

    expect(linkReportToLesson).toHaveBeenCalledWith(
      'lesson-1',
      expect.objectContaining({ feedbackId: 'fb-1', canonicalSummary: 'Zusammenfassung.' }),
      'system:distiller'
    )
    expect(createLessonFromReport).not.toHaveBeenCalled()
  })

  it('activates a clean-audited generalizable lesson and evicts over capacity', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(
      outcome({ lesson: 'Vor dem Zitieren die Richtlinie prüfen.' })
    )
    vi.mocked(createLessonFromReport).mockResolvedValue({
      id: 'lesson-new',
      status: 'active',
    } as Awaited<ReturnType<typeof createLessonFromReport>>)

    await kickLessonDistillation()

    expect(createLessonFromReport).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active', heldReason: null, actor: 'system:distiller' })
    )
    expect(evictActiveOverCapacity).toHaveBeenCalled()
  })

  it('holds an audit-flagged lesson back as a candidate', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(
      outcome({ lesson: 'Lektion.', auditPassed: false })
    )
    vi.mocked(createLessonFromReport).mockResolvedValue({
      id: 'lesson-new',
      status: 'candidate',
    } as Awaited<ReturnType<typeof createLessonFromReport>>)

    await kickLessonDistillation()

    expect(createLessonFromReport).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'candidate', heldReason: 'audit_flagged' })
    )
    expect(evictActiveOverCapacity).not.toHaveBeenCalled()
  })

  it('records a non-generalizable report as skipped, without creating anything', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(outcome({ generalizable: false }))

    await kickLessonDistillation()

    expect(recordSkippedReport).toHaveBeenCalledWith(
      expect.objectContaining({ skipReason: 'not_generalizable' })
    )
    expect(createLessonFromReport).not.toHaveBeenCalled()
  })

  it('skips a bare thumb with no signal without spending an LLM call', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([
      { ...DOWNVOTE, reason: null, comment: null, question: null, answer: null },
    ])

    await kickLessonDistillation()

    expect(distillReport).not.toHaveBeenCalled()
    expect(recordSkippedReport).toHaveBeenCalledWith(
      expect.objectContaining({ skipReason: 'no_signal' })
    )
  })

  it('defers a report on distiller error — no record, so a later sweep retries', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(outcome({ error: 'backend_unreachable' }))

    await kickLessonDistillation()

    expect(recordSkippedReport).not.toHaveBeenCalled()
    expect(createLessonFromReport).not.toHaveBeenCalled()
    expect(linkReportToLesson).not.toHaveBeenCalled()
  })

  it('links via the normalized exact-duplicate backstop when the matcher missed', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(outcome({ lesson: 'Bestehende Lektion.' }))
    vi.mocked(findLiveLessonByContent).mockResolvedValue({
      id: 'lesson-existing',
    } as Awaited<ReturnType<typeof findLiveLessonByContent>>)

    await kickLessonDistillation()

    expect(linkReportToLesson).toHaveBeenCalledWith(
      'lesson-existing',
      expect.anything(),
      'system:distiller'
    )
    expect(createLessonFromReport).not.toHaveBeenCalled()
  })

  it('pseudonymizes the organization: the hash reaches storage, the id never does', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(outcome({ generalizable: false }))

    await kickLessonDistillation()

    const stored = vi.mocked(recordSkippedReport).mock.calls[0][0]
    expect(stored.orgHash).toMatch(/^[0-9a-f]{64}$/)
    expect(stored.orgHash).not.toContain('org_abc')
    expect(JSON.stringify(stored)).not.toContain('org_abc')
  })

  it('scrubs PII from the report before it reaches the distiller', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([
      { ...DOWNVOTE, comment: 'Kontakt: office@planbau.at, falsche Antwort.' },
    ])
    vi.mocked(distillReport).mockResolvedValue(outcome({ generalizable: false }))

    await kickLessonDistillation()

    const request = vi.mocked(distillReport).mock.calls[0][0]
    expect(request.comment).not.toContain('office@planbau.at')
  })

  it('never throws — a broken pipeline must not break voting', async () => {
    vi.mocked(listUnprocessedDownvotes).mockRejectedValue(new Error('db down'))
    await expect(kickLessonDistillation()).resolves.toBeUndefined()
  })

  it('runs both effectiveness passes on every sweep: recurrence flagging and quiet-addressed retirement', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([])
    await kickLessonDistillation()
    expect(flagIneffectiveActiveLessons).toHaveBeenCalledWith(3, 'system:distiller')
    expect(retireQuietAddressedLessons).toHaveBeenCalledWith(14, 'system:distiller')
  })

  it('effectiveness passes failing is non-fatal — the sweep still processes reports', async () => {
    vi.mocked(flagIneffectiveActiveLessons).mockRejectedValue(new Error('db down'))
    vi.mocked(retireQuietAddressedLessons).mockRejectedValue(new Error('db down'))
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([])
    await expect(kickLessonDistillation()).resolves.toBeUndefined()
    expect(listUnprocessedDownvotes).toHaveBeenCalled()
  })

  it('stops retrying a report this process has failed on three times', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(distillReport).mockResolvedValue(outcome({ error: 'llm_request_failed' }))
    for (let attempt = 0; attempt < 3; attempt++) await kickLessonDistillation()
    expect(distillReport).toHaveBeenCalledTimes(3)

    await kickLessonDistillation()
    expect(distillReport).toHaveBeenCalledTimes(3)
  })

  it('prefers semantic candidates over the popularity window', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(embedNote).mockResolvedValue({ vector: [0.1, 0.2], fingerprint: 'model-a' })
    vi.mocked(listSemanticLessonCandidates).mockResolvedValue([
      { id: 'lesson-semantic', content: 'Richtlinie prüfen.' },
    ] as Awaited<ReturnType<typeof listSemanticLessonCandidates>>)
    vi.mocked(distillReport).mockResolvedValue(outcome({ generalizable: false }))

    await kickLessonDistillation()

    expect(listSemanticLessonCandidates).toHaveBeenCalled()
    expect(vi.mocked(distillReport).mock.calls[0][0].existingLessons).toEqual([
      { id: 'lesson-semantic', content: 'Richtlinie prüfen.' },
    ])
  })

  it('falls back to the popularity window when nothing is embedded', async () => {
    vi.mocked(listUnprocessedDownvotes).mockResolvedValue([DOWNVOTE])
    vi.mocked(embedNote).mockResolvedValue(null)
    vi.mocked(distillReport).mockResolvedValue(outcome({ generalizable: false }))

    await kickLessonDistillation()

    expect(listSemanticLessonCandidates).not.toHaveBeenCalled()
    expect(distillReport).toHaveBeenCalled()
  })

  it('collapses concurrent kicks into one sweep', async () => {
    vi.mocked(listUnprocessedDownvotes).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([]), 10))
    )
    await Promise.all([kickLessonDistillation(), kickLessonDistillation(), kickLessonDistillation()])
    expect(listUnprocessedDownvotes).toHaveBeenCalledTimes(1)
  })
})

describe('buildPlatformLessonsInjection', () => {
  it('formats active lessons as the bounded injectable digest', async () => {
    vi.mocked(listActiveLessonsForDigest).mockResolvedValue([
      {
        id: LESSON_A,
        category: 'wrong_source',
        reportCount: 3,
        content: 'Vor dem Zitieren die Richtlinie prüfen.',
      },
    ] as Awaited<ReturnType<typeof listActiveLessonsForDigest>>)

    const { digest } = await buildPlatformLessonsInjection()
    expect(digest).toBe(
      'PLATFORM_LESSONS v1\n- [wrong_source | 3x] "Vor dem Zitieren die Richtlinie prüfen."'
    )
  })

  it('names the lessons whose line is in the digest, so the agent can put them on the trace', async () => {
    vi.mocked(listActiveLessonsForDigest).mockResolvedValue([
      { id: LESSON_A, category: 'wrong_source', reportCount: 3, content: 'Vor dem Zitieren prüfen.' },
      { id: LESSON_B, category: 'inaccurate', reportCount: 1, content: 'Maße nie schätzen.' },
    ] as Awaited<ReturnType<typeof listActiveLessonsForDigest>>)

    expect((await buildPlatformLessonsInjection()).lessonIds).toEqual([LESSON_A, LESSON_B])
  })

  it('leaves out a lesson the digest budget cut: its id was never injected', async () => {
    vi.mocked(listActiveLessonsForDigest).mockResolvedValue([
      { id: LESSON_A, category: 'wrong_source', reportCount: 3, content: 'Kurz.' },
      { id: LESSON_B, category: 'inaccurate', reportCount: 1, content: 'x'.repeat(DIGEST_MAX_CHARS) },
    ] as Awaited<ReturnType<typeof listActiveLessonsForDigest>>)

    const injection = await buildPlatformLessonsInjection()
    expect(injection.digest).toContain('Kurz.')
    expect(injection.lessonIds).toEqual([LESSON_A])
  })

  it('returns no digest and no ids when no lesson is active', async () => {
    vi.mocked(listActiveLessonsForDigest).mockResolvedValue([])
    expect(await buildPlatformLessonsInjection()).toEqual({ digest: null, lessonIds: [] })
  })

  it('does not inject a digest cached before restricted lessons were withdrawn', async () => {
    const stale = 'PLATFORM_LESSONS v1\n- [inaccurate | 1x] "Zimmerer-Honorar 48.000 EUR."'
    vi.mocked(getCached).mockImplementationOnce(async (key, _ttl, loader) =>
      ['v1', 'v2', 'v3'].some((version) => key === `platformlessons:digest:${version}`) ? stale : loader()
    )
    vi.mocked(listActiveLessonsForDigest).mockResolvedValue([])

    expect((await buildPlatformLessonsInjection()).digest).toBeNull()
  })
})

const at = new Date('2026-01-01T00:00:00Z')
const lessonRow = (status: string) =>
  ({
    id: 'lesson-old',
    content: 'Inhalt.',
    category: 'general',
    status,
    heldReason: null,
    reportCount: 1,
    orgCount: 1,
    firstReportedAt: at,
    lastReportedAt: at,
    activatedAt: null,
    activatedBy: null,
    retiredAt: null,
    retiredReason: null,
    rootCauseStatus: 'unknown',
    rootCauseNote: null,
    createdAt: at,
    updatedAt: at,
  }) as unknown as NonNullable<Awaited<ReturnType<typeof getLesson>>>
const session = { userId: 'op-1', email: 'op@example.test' } as Parameters<typeof updateLesson>[0]

describe('an operator’s edit', () => {
  it('drops the vector of the old wording, so the next sweep embeds the new one', async () => {
    vi.mocked(getLesson).mockResolvedValue(lessonRow('active'))
    vi.mocked(updateLessonWithEvent).mockResolvedValue({ ...lessonRow('active'), content: 'Neuer Inhalt.' })

    await updateLesson(session, 'lesson-old', { content: 'Neuer Inhalt.' })

    expect(updateLessonWithEvent).toHaveBeenCalledWith(
      'lesson-old',
      { content: 'Neuer Inhalt.', embedding: null, embeddingModel: null, embeddedAt: null },
      expect.objectContaining({ action: 'edited' })
    )
  })
})

describe('operator activation at capacity', () => {
  it('activates and evicts in one repository call, never through a separate eviction', async () => {
    vi.mocked(getLesson).mockResolvedValue(lessonRow('candidate'))
    vi.mocked(activateLessonWithCapacity).mockResolvedValue({
      row: lessonRow('active'),
      evictedIds: ['other'],
    })

    const view = await updateLesson(session, 'lesson-old', { status: 'active' })

    expect(activateLessonWithCapacity).toHaveBeenCalledWith(
      'lesson-old',
      expect.objectContaining({ status: 'active', activatedBy: 'op-1' }),
      expect.objectContaining({ action: 'activated', actor: 'op-1' }),
      MAX_ACTIVE_LESSONS
    )
    expect(evictActiveOverCapacity).not.toHaveBeenCalled()
    expect(view.status).toBe('active')
  })

  it('returns the row as stored by the activation transaction', async () => {
    vi.mocked(getLesson).mockResolvedValue(lessonRow('retired'))
    vi.mocked(activateLessonWithCapacity).mockResolvedValue({
      row: { ...lessonRow('active'), activatedBy: 'op-1' },
      evictedIds: [],
    })

    const view = await updateLesson(session, 'lesson-old', { status: 'active' })

    expect(view.activatedBy).toBe('op-1')
  })
})
