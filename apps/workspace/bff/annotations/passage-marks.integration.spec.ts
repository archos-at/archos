/**
 * @vitest-environment node
 *
 * Marks on the words of a page against a REAL Postgres through the restricted
 * runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/annotations/passage-marks.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ publishToDocumentRoom: vi.fn(async (..._args: unknown[]) => undefined) }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: mocks.publishToDocumentRoom }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_passage_marks_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_passage_marks_${STAMP}`
const LONG_AGO = new Date('2026-01-05T08:00:00.000Z')

describe.skipIf(!url)('marks on the words of a page, against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let passages: typeof import('./passage-marks')
  let project = ''
  let page = { id: '', v1: '', v2: '' }

  const inOrg = <T>(run: () => PromiseLike<T>, organizationId = ORG) => withTenant({ organizationId, userId: USER }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  async function version(documentId: string, number: number, state: 'published' | 'superseded'): Promise<string> {
    return first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into document_versions (organization_id, document_id, project_id, version_number, state, file_id,
                                         content_hash, created_by, approved_by, approved_at)
          values (${ORG}, ${documentId}::uuid, ${project}::uuid, ${number}, ${state}, gen_random_uuid(),
                  ${`sha256:${randomUUID()}`}, ${USER}, ${USER}, now()) returning id`)
      )
    )
  }

  const publish = (documentId: string, versionId: string) =>
    inOrg(() => db.execute(sql`update documents set published_version_id = ${versionId}::uuid where id = ${documentId}::uuid`))

  async function newPage(): Promise<{ id: string; v1: string; v2: string }> {
    const id = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, content_type, file_id, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${project}::uuid, 'project', ${`Notiz_${randomUUID()}.md`}, 'text/markdown', gen_random_uuid(),
                  ${`proj_passage_${STAMP}`}, ${USER}, 'completed', 'clean') returning id`)
      )
    )
    const v1 = await version(id, 1, 'superseded')
    const v2 = await version(id, 2, 'published')
    await publish(id, v1)
    return { id, v1, v2 }
  }

  const markOn = async (
    versionId: string | null,
    passage: { exact: string; prefix?: string; suffix?: string } | null,
    extra: Partial<import('./repository').NewAnnotationsInput> = {}
  ): Promise<string> => {
    const [row] = await inOrg(() =>
      repo.insertDocumentAnnotations({
        organizationId: ORG,
        documentId: page.id,
        versionId,
        authorKind: 'person',
        createdBy: USER,
        marks: [
          {
            page: 1,
            shape: 'point',
            x: 0.5,
            y: 0.5,
            w: null,
            h: null,
            kind: 'hint',
            body: 'Bitte prüfen',
            basis: null,
            assigneeUserId: null,
            dueOn: null,
            ...(passage && { anchor: 'passage', passageExact: passage.exact, passagePrefix: passage.prefix || null, passageSuffix: passage.suffix || null }),
          },
        ],
        ...extra,
      })
    )
    await inOrg(() => db.execute(sql`update document_annotations set updated_at = ${LONG_AGO.toISOString()}::timestamptz where id = ${row.id}::uuid`))
    return row.id
  }

  const read = async (id: string, documentId = page.id) => {
    const row = await inOrg(() => repo.findDocumentAnnotation(ORG, documentId, id))
    if (!row) throw new Error('the mark is gone')
    return row
  }

  const moveOn = (at: { organizationId?: string; from?: string | null } = {}) =>
    passages.keepPassageMarksCurrent({ organizationId: ORG, documentId: page.id, from: page.v1, to: page.v2, ...at })

  async function rewrite(before: string, after: string, organizationId = ORG): Promise<number> {
    let reads = 0
    const follow = await passages.followPassages({
      organizationId,
      documentId: page.id,
      before: async () => {
        reads += 1
        return before
      },
    })
    await follow(after)
    return reads
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    passages = await import('./passage-marks')
    project = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${ORG}, 'Wohnbau', ${USER}, ${`proj_passage_${STAMP}`}) returning id`)
      )
    )
  })

  beforeEach(async () => {
    page = await newPage()
    mocks.publishToDocumentRoom.mockClear()
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', () => db.execute(sql`delete from projects where organization_id = ${ORG}`))
    await (await import('@/lib/db')).closeDb()
  })

  describe('when the page gets a new current version', () => {
    it('takes every mark on its words along, open or closed, without a trace on the mark', async () => {
      const open = await markOn(page.v1, { exact: 'Die Tür' })
      const closed = await markOn(page.v1, { exact: 'Das Fenster' })
      const unstamped = await markOn(null, { exact: 'Die Wand' })
      await inOrg(() =>
        db.execute(sql`update document_annotations set status = 'resolved', closed_by = ${USER}, closed_at = now() where id = ${closed}::uuid`)
      )
      await publish(page.id, page.v2)

      expect((await moveOn()).sort()).toEqual([open, closed, unstamped].sort())

      for (const id of [open, closed, unstamped]) {
        expect(await read(id)).toMatchObject({ versionId: page.v2, carryPlace: null, carryBefore: null, carriedFrom: null, updatedAt: LONG_AGO })
      }
      expect((await read(closed)).status).toBe('resolved')
    })

    it('leaves nothing to undo of an earlier carry, which would put the mark back on a replaced version', async () => {
      const carried = await markOn(page.v1, { exact: 'Die Tür' })
      await inOrg(() =>
        db.execute(sql`update document_annotations set carry_place = 'placed', carry_before = '{"versionId": null}'::jsonb where id = ${carried}::uuid`)
      )

      expect(await moveOn()).toEqual([carried])
      expect(await read(carried)).toMatchObject({ versionId: page.v2, carryBefore: null, carryPlace: null })
    })

    it('tells the readers of the page once, as nobody’s doing', async () => {
      const ids = [await markOn(page.v1, { exact: 'Die Tür' }), await markOn(page.v1, { exact: 'Das Fenster' })]
      await moveOn()

      expect(mocks.publishToDocumentRoom).toHaveBeenCalledTimes(1)
      expect(mocks.publishToDocumentRoom).toHaveBeenCalledWith(page.id, {
        kind: 'annotations.changed',
        annotationIds: expect.arrayContaining(ids),
        change: 'updated',
        actor: expect.objectContaining({ peerId: null, userId: '' }),
      })
    })

    it('leaves marks on a sheet, on an earlier version and on another page where they are, and says nothing', async () => {
      const older = await version(page.id, 3, 'superseded')
      const onSheet = await markOn(page.v1, null)
      const onOlder = await markOn(older, { exact: 'Die Tür' })
      const here = page
      page = await newPage()
      const elsewhere = await markOn(page.v1, { exact: 'Die Tür' })
      const there = page
      page = here

      expect(await moveOn()).toEqual([])

      expect((await read(onSheet)).versionId).toBe(here.v1)
      expect((await read(onOlder)).versionId).toBe(older)
      expect((await read(elsewhere, there.id)).versionId).toBe(there.v1)
      expect(mocks.publishToDocumentRoom).not.toHaveBeenCalled()
    })

    it('moves nothing of an office for another office', async () => {
      const mark = await markOn(page.v1, { exact: 'Die Tür' })

      expect(await moveOn({ organizationId: OTHER_ORG })).toEqual([])
      expect((await read(mark)).versionId).toBe(page.v1)
    })

    it('has a mark set at that very moment on the version that is current when it is written', async () => {
      await publish(page.id, page.v2)

      expect((await read(await markOn(page.v1, { exact: 'Die Tür' }, { stampCurrentVersion: true }))).versionId).toBe(page.v2)
      expect((await read(await markOn(page.v1, { exact: 'Die Tür' }))).versionId).toBe(page.v1)
    })
  })

  describe('when the text of the page is rewritten', () => {
    const before = 'Die Tür ist **90 cm** breit. Sie schlägt nach außen auf.'

    it('has the mark quote the new words, and nothing else of it changed', async () => {
      const mark = await markOn(page.v1, { exact: 'Die Tür ist 90 cm breit.', suffix: ' Sie schlägt nach außen auf.' })

      await rewrite(before, before.replace('90 cm', '100 cm'))

      expect(await read(mark)).toMatchObject({
        passageExact: 'Die Tür ist 100 cm breit.',
        passagePrefix: null,
        passageSuffix: ' Sie schlägt nach außen auf.',
        versionId: page.v1,
        updatedAt: LONG_AGO,
      })
      expect(mocks.publishToDocumentRoom).toHaveBeenCalledTimes(1)
      expect(mocks.publishToDocumentRoom).toHaveBeenCalledWith(page.id, expect.objectContaining({ annotationIds: [mark], change: 'updated' }))
    })

    it('learns the new words around a quote that stands, without telling anyone', async () => {
      const mark = await markOn(page.v1, { exact: 'Die Tür', suffix: ' ist 90 cm breit. Sie schlägt nach außen auf.' })

      await rewrite(before, `Neu. ${before}`)

      expect(await read(mark)).toMatchObject({ passageExact: 'Die Tür', passagePrefix: 'Neu. ', updatedAt: LONG_AGO })
      expect(mocks.publishToDocumentRoom).not.toHaveBeenCalled()
    })

    it('keeps the old quote when all of its words are deleted', async () => {
      const mark = await markOn(page.v1, { exact: 'Sie schlägt nach außen auf.', prefix: 'Die Tür ist 90 cm breit. ' })

      await rewrite(before, 'Die Tür ist **90 cm** breit.')

      expect(await read(mark)).toMatchObject({ passageExact: 'Sie schlägt nach außen auf.', passagePrefix: 'Die Tür ist 90 cm breit. ' })
    })

    it('does not even read the old text of a page without such marks', async () => {
      await markOn(page.v1, null)

      expect(await rewrite(before, 'Alles neu.')).toBe(0)
    })

    it('follows several marks in one go and no mark of another page or office', async () => {
      const width = await markOn(page.v1, { exact: '90 cm' })
      const swing = await markOn(page.v1, { exact: 'nach außen' })
      const here = page
      page = await newPage()
      const elsewhere = await markOn(page.v1, { exact: '90 cm' })
      const there = page
      page = here

      expect(await rewrite(before, 'Alles neu.', OTHER_ORG)).toBe(0)
      await rewrite(before, 'Die Tür ist **110 cm** breit. Sie schlägt nach innen auf.')

      expect((await read(width)).passageExact).toBe('110 cm')
      expect((await read(swing)).passageExact).toBe('nach innen')
      expect((await read(elsewhere, there.id)).passageExact).toBe('90 cm')
    })
  })
})
