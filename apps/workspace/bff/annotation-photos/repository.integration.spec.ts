/**
 * @vitest-environment node
 *
 * Photos on annotations and replies against a REAL Postgres (migration 0303), through the
 * restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/annotation-photos/repository.integration.spec.ts
 *
 * The unit specs mock this module; these prove what the database holds by itself: a draft is
 * its adder's alone, a reply's photo lands on that reply and not on the annotation, a guest's
 * unscanned photo is refused, another organization reads nothing, and deleting the reply takes
 * its photo.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_annphoto_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const ANNA = 'user_annphoto_anna'
const MIRIAM = 'user_annphoto_miriam'
const LENA = 'guest_6f1c3a2e-0b4d-4f6a-9c1e-2d3b4a5c6d7e'

describe.skipIf(!url)('photos on annotations against Postgres', () => {
  let repo: typeof import('./repository')
  let attach: typeof import('./attach')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const ids = { project: '', plan: '', annotation: '', reply: '' }

  const as = <T>(organizationId: string, run: () => Promise<T>): Promise<T> => withTenant({ organizationId, userId: ANNA }, run)
  const first = (rows: unknown): string => (rows as { rows?: { id: string }[] }).rows?.[0]?.id ?? (rows as { id: string }[])[0].id
  const draft = (addedBy: string, scan: 'not_required' | 'clean' = 'not_required') => {
    const id = randomUUID()
    return repo.insertDraftPhoto(
      {
        id,
        organizationId: ORG,
        documentId: ids.plan,
        addedBy,
        fileId: randomUUID(),
        contentType: 'image/jpeg',
        bytes: 2048,
        scan,
      },
      12
    )
  }
  const attachTo = (addedBy: string, photoIds: string[], replyId: string | null) =>
    as(ORG, () =>
      db.transaction((tx) =>
        repo.attachDraftPhotos(tx, { organizationId: ORG, documentId: ids.plan, addedBy, photoIds, annotationId: ids.annotation, replyId })
      )
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    attach = await import('./attach')
    ids.project = await as(ORG, () =>
      db.execute(sql`INSERT INTO projects (organization_id, name, created_by, collection_name)
                     VALUES (${ORG}, 'Photos', ${ANNA}, ${`c_${randomUUID()}`}) RETURNING id`)
    ).then(first)
    ids.plan = await as(ORG, () =>
      db.execute(sql`INSERT INTO documents (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, content_type)
                     VALUES (${ORG}, ${ANNA}, 'Ground floor.pdf', ${`k/${randomUUID()}`}, 'c', 'completed', 'project', ${ids.project}::uuid, 'application/pdf') RETURNING id`)
    ).then(first)
    ids.annotation = await as(ORG, () =>
      db.execute(sql`INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by, shared_with)
                     VALUES (${ORG}, ${ids.plan}::uuid, 1, 1, 'point', 0.5, 0.5, 'defect', 'Joint at the parapet', 'person', 'open', ${ANNA}, ARRAY[${LENA}]::text[]) RETURNING id`)
    ).then(first)
    ids.reply = await as(ORG, () =>
      db.execute(sql`INSERT INTO document_annotation_replies (organization_id, annotation_id, author_kind, body, created_by)
                     VALUES (${ORG}, ${ids.annotation}::uuid, 'person', 'Like this on site', ${MIRIAM}) RETURNING id`)
    ).then(first)
  })

  afterAll(async () => {
    await withPlatformAccess('annotation photo spec cleanup', () => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('keeps a draft its adder’s alone: nobody else attaches it, and it reads as a draft', async () => {
    const photo = await draft(ANNA)

    expect(await repo.countOwnDrafts(ORG, ids.plan, MIRIAM, [photo.id])).toBe(0)
    expect(await attachTo(MIRIAM, [photo.id], null)).toBe(0)
    expect(await repo.findPhotoWithItem(ORG, ids.plan, photo.id)).toMatchObject({ photo: { annotationId: null }, sharedWith: null })
  })

  it('puts a reply’s photo on that reply, and the views show it under the reply and not the annotation', async () => {
    const onAnnotation = await draft(ANNA)
    const onReply = await draft(MIRIAM)

    expect(await attachTo(ANNA, [onAnnotation.id], null)).toBe(1)
    expect(await attachTo(MIRIAM, [onReply.id], ids.reply)).toBe(1)

    const rows = await repo.listMessagePhotos(ORG, [ids.annotation])
    expect(attach.messagePhotos(rows, ids.reply).map((photo) => photo.id)).toEqual([onReply.id])
    expect(attach.messagePhotos(rows, null).map((photo) => photo.id)).toEqual([onAnnotation.id])
    expect(await repo.findPhotoWithItem(ORG, ids.plan, onReply.id)).toMatchObject({
      photo: { annotationId: ids.annotation, replyId: ids.reply },
      sharedWith: [LENA],
    })
  })

  it('refuses a guest’s photo that was not scanned clean', async () => {
    await expect(draft(LENA, 'not_required')).rejects.toThrow()
    await expect(draft(LENA, 'clean')).resolves.toMatchObject({ addedBy: LENA, scan: 'clean' })
  })

  it('lists the files of a document’s photos and their small copies, for whoever deletes the document', async () => {
    const { blobsKeptWithDocument } = await import('@/lib/files/kept-with-document')
    const photo = await repo.insertDraftPhoto(
      {
        organizationId: ORG,
        documentId: ids.plan,
        addedBy: 'user_annphoto_kept',
        fileId: randomUUID(),
        thumbnailFileId: randomUUID(),
        thumbnailContentType: 'image/jpeg',
        thumbnailBytes: 1,
        contentType: 'image/png',
        bytes: 1,
        scan: 'not_required',
      },
      12
    )

    const kept = await blobsKeptWithDocument(ORG, ids.plan)

    expect(kept).toEqual(expect.arrayContaining([photo.fileId, photo.thumbnailFileId]))
    expect(await blobsKeptWithDocument('org_annphoto_other', ids.plan)).toEqual([])
  })

  it('stops at the most drafts one person may hold on a document', async () => {
    const few = (addedBy: string) =>
      repo.insertDraftPhoto(
        { organizationId: ORG, documentId: ids.plan, addedBy, fileId: randomUUID(), contentType: 'image/png', bytes: 1, scan: 'not_required' },
        1
      )
    await few('user_annphoto_jakob')

    await expect(few('user_annphoto_jakob')).rejects.toBeInstanceOf(repo.TooManyDraftsError)
  })

  it('clears only the drafts their adder left before the cut-off', async () => {
    const left = await repo.insertDraftPhoto(
      { organizationId: ORG, documentId: ids.plan, addedBy: 'user_annphoto_paul', fileId: randomUUID(), contentType: 'image/jpeg', bytes: 1, scan: 'not_required', addedAt: new Date(Date.now() - 2 * 86_400_000) },
      12
    )
    const fresh = await repo.insertDraftPhoto(
      { organizationId: ORG, documentId: ids.plan, addedBy: 'user_annphoto_paul', fileId: randomUUID(), contentType: 'image/jpeg', bytes: 1, scan: 'not_required' },
      12
    )

    const cleared = await repo.deleteStaleDrafts(ORG, ids.plan, 'user_annphoto_paul', new Date(Date.now() - 86_400_000))

    expect(cleared.map((row) => row.id)).toEqual([left.id])
    expect(await repo.countOwnDrafts(ORG, ids.plan, 'user_annphoto_paul', [left.id, fresh.id])).toBe(1)
  })

  it('shows another organization nothing', async () => {
    const photo = await draft(ANNA)

    expect(await repo.findPhotoWithItem(OTHER_ORG, ids.plan, photo.id)).toBeNull()
    expect(await repo.listMessagePhotos(OTHER_ORG, [ids.annotation])).toEqual([])
  })

  it('takes a reply’s photo with the reply, and leaves the annotation’s own', async () => {
    await as(ORG, () => db.execute(sql`DELETE FROM document_annotation_replies WHERE id = ${ids.reply}::uuid`))

    const rows = await repo.listMessagePhotos(ORG, [ids.annotation])
    expect(rows.map((row) => row.replyId)).toEqual([null])
  })
})
