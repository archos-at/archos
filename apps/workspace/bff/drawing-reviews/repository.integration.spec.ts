/**
 * @vitest-environment node
 *
 * Review rounds (migration 0297, ADR-0210) against a real Postgres through the restricted runtime role:
 * bash scripts/rls-test-db.sh --only bff/drawing-reviews/repository.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AGENT_KIND } from '@/lib/agent-kind'


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_reviews_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const MIRIAM = `user_miriam_${STAMP}`
const ANNA = `user_anna_${STAMP}`
const JAKOB = `guest_${crypto.randomUUID()}`

describe('the review rounds suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('review rounds against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let marks: typeof import('@/lib/annotations/repository')
  const ids = { project: '', document: '' }

  const inOrg = <T>(organizationId: string, run: () => PromiseLike<T>) => withTenant({ organizationId, userId: MIRIAM }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  const people = [
    { personId: MIRIAM, name: 'Miriam Hofer', role: 'reviews' as const, label: null, external: false },
    { personId: ANNA, name: 'Anna Berger', role: 'drafts' as const, label: null, external: false },
    { personId: JAKOB, name: 'Jakob Huber', role: 'responds' as const, label: 'Structural', external: true },
  ]

  const mark = (extra: Partial<import('@/lib/annotations/repository').NewAnnotationValues> = {}): import('@/lib/annotations/repository').NewAnnotationValues => ({
    page: 1,
    shape: 'point',
    x: 0.5,
    y: 0.5,
    w: null,
    h: null,
    kind: 'defect',
    body: 'Unit 8 WC door: swing outward',
    basis: null,
    assigneeUserId: ANNA,
    dueOn: null,
    ...extra,
  })

  const insertMarks = (values: import('@/lib/annotations/repository').NewAnnotationValues[], createdBy = MIRIAM, authorKind: 'person' | typeof AGENT_KIND = 'person') =>
    marks.insertDocumentAnnotations({ organizationId: ORG, documentId: ids.document, versionId: null, authorKind, createdBy, marks: values })

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    marks = await import('@/lib/annotations/repository')
    ids.project = first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${ORG}, 'Nordbahnstrasse', ${MIRIAM}, ${`proj_reviews_${STAMP}`}) returning id`)
      )
    )
    ids.document = first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${ids.project}::uuid, 'project', 'A-102.pdf', gen_random_uuid(),
                  ${`proj_reviews_${STAMP}`}, ${MIRIAM}, 'completed', 'clean') returning id`)
      )
    )
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      for (const organizationId of [ORG, OTHER_ORG]) await db.execute(sql`delete from projects where organization_id = ${organizationId}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('opens one round per document, with its people, due day and note', async () => {
    const start = (note: string) =>
      repo.insertReview({ organizationId: ORG, documentId: ids.document, versionId: null, dueOn: '2026-12-11', note, startedBy: MIRIAM, people })
    const id = await start('Please look at the doors first.')
    expect(id).toBeTruthy()
    expect(await start('A second one')).toBeNull()

    const review = await repo.findReview(ORG, ids.document)
    expect(review).toMatchObject({ id, dueOn: '2026-12-11', note: 'Please look at the doors first.', closedAt: null })
    const stored = review?.people.map(({ personId, role, label, external }) => [personId, role, label, external])
    expect(stored?.sort()).toEqual(
      [
        [MIRIAM, 'reviews', null, false],
        [ANNA, 'drafts', null, false],
        [JAKOB, 'responds', 'Structural', true],
      ].sort()
    )
  })

  it('keeps a response while the person still responds, and clears it when their role changes', async () => {
    const review = await repo.findReview(ORG, ids.document)
    const reviewId = review!.id
    const respond = (personId: string) =>
      repo.recordResponse({ organizationId: ORG, reviewId, personId, response: 'comments_proceed', note: null, at: new Date('2026-12-02T10:00:00Z') })
    expect(await respond(ANNA)).toBe(false)
    expect(await respond(JAKOB)).toBe(true)

    await repo.updateReview({ organizationId: ORG, reviewId, by: MIRIAM, people, note: 'Doors first, then the shafts.' })
    let after = await repo.findReview(ORG, ids.document)
    expect(after?.note).toBe('Doors first, then the shafts.')
    expect(after?.people.find((person) => person.personId === JAKOB)).toMatchObject({ response: 'comments_proceed' })

    await repo.updateReview({ organizationId: ORG, reviewId, by: MIRIAM, people: people.map((person) => (person.personId === JAKOB ? { ...person, role: 'follows' as const } : person)) })
    after = await repo.findReview(ORG, ids.document)
    expect(after?.people.find((person) => person.personId === JAKOB)).toMatchObject({ role: 'follows', response: null })
  })

  it('remembers the visit before the last one, and a visit within the hour does not move it', async () => {
    expect(await repo.recordVisit(ORG, ids.document, MIRIAM, new Date('2026-12-01T08:00:00Z'))).toBeNull()
    expect(await repo.recordVisit(ORG, ids.document, MIRIAM, new Date('2026-12-01T08:30:00Z'))).toBeNull()
    const previous = await repo.recordVisit(ORG, ids.document, MIRIAM, new Date('2026-12-04T09:00:00Z'))
    expect(previous?.toISOString()).toBe('2026-12-01T08:30:00.000Z')
    expect((await repo.readPreviousVisit(ORG, ids.document, MIRIAM))?.toISOString()).toBe('2026-12-01T08:30:00.000Z')
  })

  it('sends only what the drafter marked done for that raiser, once', async () => {
    const [mine, anothers, notDone] = await insertMarks([mark(), mark({ body: 'Unit 5 sill' }), mark({ body: 'Unit 6 bath door' })])
    const [byAnna] = await insertMarks([mark({ body: 'Raised by Anna' })], ANNA)
    const done = (id: string, doneBy: string) =>
      marks.updateDocumentAnnotation(ORG, ids.document, id, 'open', {
        done: { doneBy, doneAt: new Date('2026-12-14T16:00:00Z'), doneHow: 'changed', doneIn: null, sentAt: null },
      })
    await done(mine.id, ANNA)
    await done(byAnna.id, ANNA)
    await done(anothers.id, MIRIAM)

    const at = new Date('2026-12-15T12:00:00Z')
    expect(await repo.markSent(ORG, ids.document, ANNA, MIRIAM, at)).toEqual([mine.id])
    expect(await repo.markSent(ORG, ids.document, ANNA, MIRIAM, at)).toEqual([])
    expect((await marks.findDocumentAnnotation(ORG, ids.document, mine.id))?.sentAt?.toISOString()).toBe(at.toISOString())
    expect((await marks.findDocumentAnnotation(ORG, ids.document, notDone.id))?.sentAt ?? null).toBeNull()
  })

  it('notes a change once per person, and only a change', async () => {
    const facts = { revision: 2, guard: null, area: 'Unit 8', before: '0.80 m', after: '0.90 m' }
    const [change] = await insertMarks([mark({ kind: 'change', assigneeUserId: null, change: facts })], MIRIAM, AGENT_KIND)
    const [correction] = await insertMarks([mark()])
    const at = new Date('2026-12-16T09:00:00Z')
    expect(await repo.insertNotes(ORG, ids.document, ANNA, [change.id, correction.id], at)).toEqual({ noted: [change.id], bulkNote: null })
    expect(await repo.insertNotes(ORG, ids.document, ANNA, [change.id], at)).toEqual({ noted: [], bulkNote: null })
    expect(await repo.insertNotes(ORG, ids.document, JAKOB, [change.id], at)).toEqual({ noted: [change.id], bulkNote: null })
  })

  it('keeps many changes noted at once as one bulk record, and one alone as none', async () => {
    const facts = { revision: 2, guard: null, area: 'Unit 9', before: '1.00 m', after: '1.10 m' }
    const [first, second] = await insertMarks(
      [mark({ kind: 'change', assigneeUserId: null, change: facts }), mark({ kind: 'change', assigneeUserId: null, change: facts })],
      MIRIAM,
      AGENT_KIND
    )
    const at = new Date('2026-12-16T10:00:00Z')
    const bulk = { groupedBy: 'area' as const, label: 'Unit 9', skipped: 1 }
    const both = await repo.insertNotes(ORG, ids.document, ANNA, [first.id, second.id], at, bulk)
    expect([...both.noted].sort()).toEqual([first.id, second.id].sort())
    expect(both.bulkNote).toMatchObject({ personId: ANNA, groupedBy: 'area', label: 'Unit 9', noted: 2, skipped: 1 })
    expect((await repo.insertNotes(ORG, ids.document, JAKOB, [first.id], at, bulk)).bulkNote).toBeNull()
  })

  it('keeps one bulk record when the same changes are noted twice at once', async () => {
    const facts = { revision: 2, guard: null, area: 'Unit 10', before: '2.00 m', after: '2.10 m' }
    const made = await insertMarks(
      [mark({ kind: 'change', assigneeUserId: null, change: facts }), mark({ kind: 'change', assigneeUserId: null, change: facts })],
      MIRIAM,
      AGENT_KIND
    )
    const asked = made.map((row) => row.id)
    const bulk = { groupedBy: 'area' as const, label: 'Unit 10', skipped: 0 }
    const at = new Date('2026-12-16T11:00:00Z')
    const twice = await Promise.all([1, 2].map(() => repo.insertNotes(ORG, ids.document, ANNA, asked, at, bulk)))
    expect(twice.filter((answer) => answer.bulkNote !== null)).toHaveLength(1)
    expect(twice.flatMap((answer) => answer.noted).sort()).toEqual([...asked].sort())
  })

  const failed: import('./comparisons-repository').ComparisonOutcome = {
    state: 'failed',
    reasons: [{ reason: 'few_shared', side: null, count: null }],
    answers: [],
    alignedBy: null,
    matrix: null,
    anchors: null,
    grid: [],
    maxDeviationMm: null,
    detectsFromMm: null,
    scale: null,
    titleBlockExcluded: false,
    notCompared: [],
    differences: 0,
    leftOut: 0,
    olderPage: null,
    declared: null,
  }
  const found = (differences: number): import('./comparisons-repository').ComparisonOutcome => ({
    ...failed,
    state: 'aligned',
    reasons: [],
    alignedBy: 'texts',
    matrix: [1, 0, 0, 1, 0, 0],
    differences,
  })

  it('hands a page whose picked points never ran back for points, and leaves every other page as it is', async () => {
    const comparisons = await import('./comparisons-repository')
    const pair = { organizationId: ORG, documentId: ids.document, versionId: null, olderDocumentId: ids.document, olderVersionId: null }
    const rows = await Promise.all([1, 2, 3].map((page) => comparisons.saveComparison(pair, page, 2, failed)))
    const points = { older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.12, 0.1], [0.92, 0.8]] } as import('@/lib/db/schema/revision-comparisons').PickedPoints
    for (const row of rows.slice(0, 2)) {
      expect(await comparisons.pickComparisonPoints({ organizationId: ORG, comparisonId: row.id, points, pointsBy: ANNA })).toMatchObject({ state: 'pending' })
    }

    expect(await comparisons.releasePickedPages({ ...pair, organizationId: OTHER_ORG }, [1, 2])).toBe(0)
    expect(await comparisons.releasePickedPages(pair, [2, 3])).toBe(1)
    const pages = (await comparisons.listPairComparisons(pair)).map((row) => [row.page, row.state, row.points !== null])
    expect(pages).toEqual([
      [1, 'pending', true],
      [2, 'failed', true],
      [3, 'failed', false],
    ])
  })

  describe('a document of many pages in several versions', () => {
    const PAGES = 60
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute))
    const versions: string[] = []
    let documentId = ''
    let comparisons: typeof import('./comparisons-repository')
    const pairOf = (newer: number, older: number) => ({
      organizationId: ORG,
      documentId,
      versionId: versions[newer - 1],
      olderDocumentId: documentId,
      olderVersionId: versions[older - 1],
    })

    beforeAll(async () => {
      comparisons = await import('./comparisons-repository')
      documentId = first(
        await inOrg(ORG, () =>
          db.execute<{ id: string }>(sql`
            insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by, status, screening_outcome)
            values (${ORG}, ${ids.project}::uuid, 'project', 'Ausführungsplanung.pdf', gen_random_uuid(), ${`proj_reviews_${STAMP}`}, ${MIRIAM}, 'completed', 'clean')
            returning id`)
        )
      )
      for (const number of [1, 2, 3, 4]) {
        versions.push(
          first(
            await inOrg(ORG, () =>
              db.execute<{ id: string }>(sql`
                insert into document_versions (organization_id, document_id, project_id, version_number, state, file_id,
                                               content_hash, created_by, approved_by, approved_at)
                values (${ORG}, ${documentId}::uuid, ${ids.project}::uuid, ${number}, ${number === 4 ? 'published' : 'superseded'}, gen_random_uuid(),
                        ${`sha256:${STAMP}${number}`}, ${MIRIAM}, ${MIRIAM}, now()) returning id`)
            )
          )
        )
      }
      for (let page = 1; page <= PAGES; page += 1) {
        await comparisons.saveComparison(pairOf(2, 1), page, 2, found(2), at(0))
        await comparisons.saveComparison(pairOf(3, 2), page, 3, page % 2 === 0 ? found(1) : failed, at(1))
        await comparisons.saveComparison(pairOf(4, 2), page, 4, found(9), at(2))
        await comparisons.saveComparison(pairOf(4, 3), page, 4, page === 55 ? failed : found(1), at(3))
      }
    })

    it('counts what each version brought over every page, from the newest comparison laid on it', async () => {
      const counted = await comparisons.countDifferencesByVersion(ORG, documentId)
      expect(new Map(counted.map((one) => [one.versionId, one.changes]))).toEqual(
        new Map([
          [versions[1], 2 * PAGES],
          [versions[2], PAGES / 2],
          [versions[3], PAGES - 1],
        ])
      )
      expect(await comparisons.countDifferencesByVersion(OTHER_ORG, documentId)).toEqual([])
    })

    it('finds the comparison of the version that is current, and shows every page of it', async () => {
      expect(await comparisons.findCurrentPair(ORG, documentId, versions[3])).toEqual(pairOf(4, 3))
      expect(await comparisons.findCurrentPair(ORG, documentId, versions[0])).toBeNull()
      expect(await comparisons.findCurrentPair(ORG, documentId, null)).toEqual(pairOf(4, 3))
      expect(await comparisons.findCurrentPair(OTHER_ORG, documentId, versions[3])).toBeNull()

      const { pages, cut } = await comparisons.listShownPages(pairOf(4, 3))
      expect(cut).toBe(false)
      expect(pages.map((row) => row.page)).toEqual(Array.from({ length: PAGES }, (_, index) => index + 1))
    })

    it('shows the page that waits for points and says so where there are more pages than it shows', async () => {
      const pair = pairOf(3, 1)
      const waiting = comparisons.MAX_PAGES_SHOWN + 5
      for (let page = 1; page < waiting; page += 1) await comparisons.saveComparison(pair, page, 3, found(1), at(0))
      await comparisons.saveComparison(pair, waiting, 3, failed, at(0))

      const { pages, cut } = await comparisons.listShownPages(pair)
      expect(cut).toBe(true)
      expect(pages).toHaveLength(comparisons.MAX_PAGES_SHOWN)
      expect(pages.at(-1)).toMatchObject({ page: waiting, state: 'failed' })
    })

    it('hands the points picked on a late page to the next run, and keeps one row for a run that broke off', async () => {
      const pair = pairOf(4, 3)
      const page = await comparisons.findComparison(pair, 55)
      const points = { older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.12, 0.1], [0.92, 0.8]] } as import('@/lib/db/schema/revision-comparisons').PickedPoints
      await comparisons.pickComparisonPoints({ organizationId: ORG, comparisonId: page!.id, points, pointsBy: ANNA })
      expect((await comparisons.listPairComparisons(pair)).filter((row) => row.points).map((row) => row.page)).toEqual([55])

      await comparisons.keepInterrupted(pair, 4)
      await comparisons.keepInterrupted(pair, 4)
      expect((await comparisons.listPairComparisons(pair)).slice(PAGES - 1).map((row) => row.page)).toEqual([PAGES, PAGES + 1])
    })
  })

  it('closes the round, after which it no longer changes', async () => {
    const review = await repo.findReview(ORG, ids.document)
    expect(await repo.updateReview({ organizationId: ORG, reviewId: review!.id, by: MIRIAM, close: { by: MIRIAM, at: new Date('2026-12-22T17:00:00Z') } })).toBe(true)
    expect(await repo.updateReview({ organizationId: ORG, reviewId: review!.id, by: MIRIAM, dueOn: '2027-01-08' })).toBe(false)
    const closed = await repo.findReview(ORG, ids.document)
    expect(closed?.closedAt?.toISOString()).toBe('2026-12-22T17:00:00.000Z')
    expect(closed?.dueOn).toBe('2026-12-11')
  })

  it('shows another organization nothing', async () => {
    expect(await repo.findReview(OTHER_ORG, ids.document)).toBeNull()
    expect(await repo.listReviews(OTHER_ORG, ids.document)).toEqual([])
    expect(await repo.markSent(OTHER_ORG, ids.document, ANNA, MIRIAM, new Date())).toEqual([])
  })
})
