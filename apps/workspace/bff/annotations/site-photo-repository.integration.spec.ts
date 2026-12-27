/**
 * @vitest-environment node
 *
 * Site photos as evidence on marks against a REAL Postgres (migration 0289), through the
 * restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/annotations/site-photo-repository.integration.spec.ts
 *
 * The unit specs mock this module; these prove what the database holds by itself: one row per
 * mark and photo, a recheck replaces the verdict, a mark a full check did not find loses its
 * link, an unknown verdict is refused, another organization reads nothing, and deleting the
 * photo takes the link.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'


import { memberReader } from '@/lib/documents/document-reader'
import { READING_KEY } from '@/lib/files/state-mapping'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_photo_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const ANNA = 'user_photo_anna'
const SCOPE = { reader: memberReader(ANNA), hiddenFolderIds: [] }

describe.skipIf(!url)('site photos on marks against Postgres', () => {
  let repo: typeof import('./site-photo-repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const ids = { project: '', plan: '', photo: '', first: '', second: '' }

  const as = <T>(organizationId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId, userId: ANNA }, run)
  const first = (rows: unknown): string => (rows as { rows?: { id: string }[] }).rows?.[0]?.id ?? (rows as { id: string }[])[0].id
  const insertDocument = (name: string, contentType: string) =>
    as(ORG, () =>
      db.execute(sql`INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, content_type)
                     VALUES (${ORG}, ${ANNA}, ${name}, gen_random_uuid(), 'c', 'completed', 'project', ${ids.project}::uuid, ${contentType}) RETURNING id`)
    ).then(first)
  const insertMark = (number: number) =>
    as(ORG, () =>
      db.execute(sql`INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by)
                     VALUES (${ORG}, ${ids.plan}::uuid, ${number}, 1, 'point', 0.5, 0.5, 'defect', 'Fire door missing', 'person', 'open', ${ANNA}) RETURNING id`)
    ).then(first)
  const store = (shown: { annotationId: string; verdict: 'fixed' | 'still' | 'unclear' }[], notShown: string[] = []) =>
    as(ORG, () =>
      repo.storeSitePhotoVerdicts({
        organizationId: ORG,
        photoDocumentId: ids.photo,
        shown,
        notShown,
        checkedBy: ANNA,
        checkedByKind: 'person',
      })
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./site-photo-repository')
    ids.project = await as(ORG, () =>
      db.execute(sql`INSERT INTO projects (organization_id, name, created_by, collection_name)
                     VALUES (${ORG}, 'Site', ${ANNA}, ${`c_${randomUUID()}`}) RETURNING id`)
    ).then(first)
    ids.plan = await insertDocument('Ground floor.pdf', 'application/pdf')
    ids.photo = await insertDocument('Site 2026-12-01.jpg', 'image/jpeg')
    ids.first = await insertMark(1)
    ids.second = await insertMark(2)
  })

  afterAll(async () => {
    await withPlatformAccess('site photo spec cleanup', () => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('links a mark to the photo, replaces the verdict on a recheck, and reads it from both sides', async () => {
    await store([{ annotationId: ids.first, verdict: 'still' }])
    await store([
      { annotationId: ids.first, verdict: 'fixed' },
      { annotationId: ids.second, verdict: 'unclear' },
    ])

    const marks = await as(ORG, () => repo.listPhotoMarks(ORG, ids.photo, SCOPE))
    expect(marks.map((mark) => [mark.number, mark.verdict, mark.documentName])).toEqual(
      expect.arrayContaining([
        [1, 'fixed', 'Ground floor.pdf'],
        [2, 'unclear', 'Ground floor.pdf'],
      ])
    )
    const photos = await as(ORG, () => repo.listMarkSitePhotos(ORG, [ids.first], SCOPE))
    expect(photos).toMatchObject([{ annotationId: ids.first, photoDocumentId: ids.photo, name: 'Site 2026-12-01.jpg', verdict: 'fixed' }])
    expect(await as(ORG, () => repo.marksWithSitePhotos(ORG, [ids.first]))).toBe(true)
  })

  it('dates the photo by when it was taken, and by its upload as long as nobody read that', async () => {
    const takenAt = async () => (await as(ORG, () => repo.listMarkSitePhotos(ORG, [ids.first], SCOPE)))[0].takenAt.toISOString()
    expect((await takenAt()).slice(0, 10)).not.toBe('2026-08-27')

    const read = JSON.stringify({ [READING_KEY]: { capture: { capturedAt: '2026-08-27T10:15:30+02:00' } } })
    await as(ORG, () => db.execute(sql`UPDATE documents SET metadata = ${read}::text::jsonb WHERE id = ${ids.photo}::uuid`))
    expect(await takenAt()).toBe('2026-08-27T08:15:30.000Z')
  })

  it('forgets a mark a full check no longer found', async () => {
    await store([{ annotationId: ids.first, verdict: 'fixed' }], [ids.second])

    const marks = await as(ORG, () => repo.listPhotoMarks(ORG, ids.photo, SCOPE))
    expect(marks.map((mark) => mark.annotationId)).toEqual([ids.first])
  })

  it('refuses a verdict it does not know', async () => {
    await expect(
      as(ORG, () =>
        db.execute(sql`INSERT INTO mark_site_photos (annotation_id, photo_document_id, organization_id, verdict, checked_by, checked_by_kind)
                       VALUES (${ids.second}::uuid, ${ids.photo}::uuid, ${ORG}, 'probably', ${ANNA}, 'person')`)
      )
    ).rejects.toThrow()
  })

  it('shows another organization nothing', async () => {
    expect(await as(OTHER_ORG, () => repo.listPhotoMarks(OTHER_ORG, ids.photo, SCOPE))).toEqual([])
    expect(await as(OTHER_ORG, () => repo.marksWithSitePhotos(OTHER_ORG, [ids.first]))).toBe(false)
  })

  it('takes the link with the photo', async () => {
    await as(ORG, () => db.execute(sql`DELETE FROM documents WHERE id = ${ids.photo}::uuid`))

    expect(await as(ORG, () => repo.marksWithSitePhotos(ORG, [ids.first]))).toBe(false)
  })
})
