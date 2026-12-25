/**
 * @vitest-environment node
 *
 * The changes the one engine found per page pair (migration 0317, ADR-0218) against a real Postgres through the
 * restricted runtime role:
 * bash scripts/rls-test-db.sh --only bff/drawing-reviews/revision-changes-repository.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AGENT_KIND } from '@/lib/agent-kind'
import { MAX_CHANGES_PER_PAGE, type RevisionChangeKind } from '@/lib/db/schema/revision-changes'
import type { ChangeValues } from './revision-changes-repository'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_revision_changes_${STAMP}`
const MIRIAM = `user_miriam_${STAMP}`

describe('the revision changes suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('revision changes against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./revision-changes-repository')
  let marks: typeof import('@/lib/annotations/repository')
  const ids = { project: '', document: '', comparison: '', annotation: '' }

  const inOrg = <T>(run: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: MIRIAM }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  const change = (foundAt: number, x: number, kind: RevisionChangeKind = 'changed'): ChangeValues => ({
    foundAt,
    kind,
    newerBox: { x, y: 0.5, w: 0.02, h: 0.02 },
    olderBox: null,
    figures: [],
    guard: null,
    area: null,
    words: `Änderung bei ${x}`,
    wordsBy: 'rule',
    move: null,
    inkBefore: [],
  })

  const save = (...changes: ChangeValues[]) => repo.saveChanges(ORG, ids.comparison, changes)
  const listed = async () =>
    (await repo.listChanges(ORG, [ids.comparison])).map((row) => [row.foundAt, row.newerBox.x, row.annotationId])

  const keptFrom = (foundAt: number, words: string) =>
    inOrg(() =>
      db.execute(sql`
        insert into revision_changes (organization_id, comparison_id, found_at, newer_box, kind, words, from_annotation_id)
        values (${ORG}, ${ids.comparison}::uuid, ${foundAt}, '{"x": 0.7, "y": 0.5, "w": 0.02, "h": 0.02}'::jsonb, 'moved', ${words},
                ${ids.annotation}::uuid)`)
    )
  const dropKept = () => inOrg(() => db.execute(sql`delete from revision_changes where comparison_id = ${ids.comparison}::uuid`))

  const itemAt = async (foundAt: number, x: number) => {
    const [item] = await marks.insertDocumentAnnotations({
      organizationId: ORG,
      documentId: ids.document,
      versionId: null,
      authorKind: AGENT_KIND,
      createdBy: MIRIAM,
      marks: [
        {
          page: 1,
          shape: 'region',
          x,
          y: 0.5,
          w: 0.02,
          h: 0.02,
          kind: 'change',
          body: `Änderung bei ${x}`,
          basis: null,
          assigneeUserId: null,
          dueOn: null,
          change: { revision: 2, guard: null, area: null, before: null, after: null },
          foundIn: ids.comparison,
          foundAt,
        },
      ],
    })
    return item.id
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./revision-changes-repository')
    marks = await import('@/lib/annotations/repository')
    ids.project = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${ORG}, 'Nordbahnstrasse', ${MIRIAM}, ${`proj_revision_changes_${STAMP}`}) returning id`)
      )
    )
    ids.document = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${ids.project}::uuid, 'project', 'A-102.pdf', gen_random_uuid(),
                  ${`proj_revision_changes_${STAMP}`}, ${MIRIAM}, 'completed', 'clean') returning id`)
      )
    )
    ids.comparison = first(
      await inOrg(() =>
        db.execute<{ id: string }>(sql`
          insert into revision_comparisons (organization_id, document_id, older_document_id, page, state, aligned_by, matrix)
          values (${ORG}, ${ids.document}::uuid, ${ids.document}::uuid, 1, 'aligned', 'texts', '[1, 0, 0, 1, 0, 0]'::jsonb) returning id`)
      )
    )
    const [asked] = await marks.insertDocumentAnnotations({
      organizationId: ORG,
      documentId: ids.document,
      versionId: null,
      authorKind: 'person',
      createdBy: MIRIAM,
      marks: [
        {
          page: 1,
          shape: 'point',
          x: 0.1,
          y: 0.5,
          w: null,
          h: null,
          kind: 'defect',
          body: 'Bad-Tür auf 90 cm verbreitern',
          basis: null,
          assigneeUserId: null,
          dueOn: null,
        },
      ],
    })
    ids.annotation = asked.id
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`delete from revision_comparisons where organization_id = ${ORG}`)
      await db.execute(sql`delete from projects where organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('keeps nothing from a run before that found a change at a place this run left empty', async () => {
    await save(change(0, 0.1), change(1, 0.2), change(2, 0.3))
    await save(change(0, 0.1), change(2, 0.3))

    expect(await listed()).toEqual([
      [0, 0.1, null],
      [2, 0.3, null],
    ])
  })

  it('names the change item written for each change, and none once another change took its place', async () => {
    await save(change(0, 0.1), change(1, 0.2))
    const item = await itemAt(0, 0.1)
    expect(await listed()).toEqual([
      [0, 0.1, item],
      [1, 0.2, null],
    ])

    await save(change(0, 0.4))
    expect(await listed()).toEqual([[0, 0.4, null]])
  })

  it('names the item a change was kept from, also once that item is gone, but no pin that lives on of its own', async () => {
    const item = await itemAt(2, 0.7)
    await save(change(2, 0.7))
    await inOrg(() => db.execute(sql`update revision_changes set from_annotation_id = ${item}::uuid where comparison_id = ${ids.comparison}::uuid and found_at = 2`))
    expect(await listed()).toEqual([[2, 0.7, item]])

    await save(change(2, 0.9))
    expect(await listed()).toEqual([
      [2, 0.9, null],
      [MAX_CHANGES_PER_PAGE + 2, 0.7, item],
    ])

    await inOrg(() => db.execute(sql`delete from document_annotations where id = ${item}::uuid`))
    expect((await listed()).at(-1)).toEqual([MAX_CHANGES_PER_PAGE + 2, 0.7, item])

    await dropKept()
    await keptFrom(MAX_CHANGES_PER_PAGE, 'Tür 80 → 90 cm')
    expect(await listed()).toEqual([[MAX_CHANGES_PER_PAGE, 0.7, null]])
    await dropKept()
  })

  it('leaves a change kept from an Anmerkung past the engine’s places as it was, whatever the engine finds again', async () => {
    await save(change(0, 0.1))
    await keptFrom(MAX_CHANGES_PER_PAGE, 'Tür 80 → 90 cm')
    await save(change(0, 0.2), change(1, 0.3))
    await save()

    const rows = await repo.listChanges(ORG, [ids.comparison])
    expect(rows.map((row) => [row.foundAt, row.kind, row.words, row.newerBox.x, row.fromAnnotationId])).toEqual([
      [MAX_CHANGES_PER_PAGE, 'moved', 'Tür 80 → 90 cm', 0.7, ids.annotation],
    ])
    await dropKept()
  })

  const linkFrom = (foundAt: number) =>
    inOrg(() =>
      db.execute(sql`
        update revision_changes set from_annotation_id = ${ids.annotation}::uuid
        where comparison_id = ${ids.comparison}::uuid and found_at = ${foundAt}`)
    )
  const held = async () =>
    (await repo.listChanges(ORG, [ids.comparison])).map((row) => [row.foundAt, row.newerBox.x, row.fromAnnotationId])

  it('keeps an Anmerkung’s change at its place while a run finds the same change there', async () => {
    await save(change(0, 0.1))
    await linkFrom(0)

    await save(change(0, 0.1), change(1, 0.2))
    expect(await held()).toEqual([
      [0, 0.1, ids.annotation],
      [1, 0.2, null],
    ])
    await dropKept()
  })

  it('moves an Anmerkung’s change a run no longer finds past the engine’s places, with its link and its words', async () => {
    await save(...[0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((x, at) => change(at, x)))
    await linkFrom(5)

    await save(change(0, 0.1), change(1, 0.2), change(2, 0.3))
    const rows = await repo.listChanges(ORG, [ids.comparison])
    expect(rows.map((row) => [row.foundAt, row.newerBox.x, row.fromAnnotationId, row.words])).toEqual([
      [0, 0.1, null, 'Änderung bei 0.1'],
      [1, 0.2, null, 'Änderung bei 0.2'],
      [2, 0.3, null, 'Änderung bei 0.3'],
      [MAX_CHANGES_PER_PAGE + 5, 0.6, ids.annotation, 'Änderung bei 0.6'],
    ])
    await dropKept()
  })

  it('moves an Anmerkung’s change whose place now holds another change past the engine’s places, and the new change takes the place', async () => {
    await save(change(0, 0.1))
    await linkFrom(0)

    await save(change(0, 0.4))
    expect(await held()).toEqual([
      [0, 0.4, null],
      [MAX_CHANGES_PER_PAGE, 0.1, ids.annotation],
    ])
    await dropKept()
  })

  const someoneWaits = async () => {
    const rows = await inOrg(() =>
      db.execute<{ n: number }>(sql`
        select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where not l.granted and a.datname = current_database() and a.query ilike '%revision_c%'`)
    )
    return Number(Array.from(rows)[0]?.n ?? 0) > 0
  }

  it('keeps the link a backfill sets while a run of the same pair waits for it, by moving the change past the engine’s places', async () => {
    await save(change(0, 0.1))
    let linked: () => void = () => {}
    let release: () => void = () => {}
    const isLinked = new Promise<void>((resolve) => (linked = resolve))
    const gate = new Promise<void>((resolve) => (release = resolve))
    const backfill = inOrg(() =>
      db.transaction(async (tx) => {
        await tx.execute(sql`select id from revision_comparisons where id = ${ids.comparison}::uuid for update`)
        await tx.execute(sql`
          update revision_changes set from_annotation_id = ${ids.annotation}::uuid
          where comparison_id = ${ids.comparison}::uuid and found_at = 0`)
        linked()
        await gate
      })
    )
    await isLinked
    const rerun = save(change(0, 0.4))
    for (let tries = 0; tries < 200 && !(await someoneWaits()); tries++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    release()
    await Promise.all([backfill, rerun])

    expect(await held()).toEqual([
      [0, 0.4, null],
      [MAX_CHANGES_PER_PAGE, 0.1, ids.annotation],
    ])
    await dropKept()
  })

  it('lists every change of a page: a full page of the engine’s and the ones kept past it', async () => {
    await save(...Array.from({ length: MAX_CHANGES_PER_PAGE }, (_, at) => change(at, 0.01 + at / 1000)))
    await keptFrom(MAX_CHANGES_PER_PAGE + 3, 'Brüstung 90 → 100 cm')

    const rows = await repo.listChanges(ORG, [ids.comparison])
    expect(rows).toHaveLength(MAX_CHANGES_PER_PAGE + 1)
    expect(rows.at(-1)).toMatchObject({ foundAt: MAX_CHANGES_PER_PAGE + 3, fromAnnotationId: ids.annotation })
    await dropKept()
  })

  it('keeps a run that broke off as one failed page after the compared ones, until a run goes through', async () => {
    const { listPairComparisons, keepInterrupted, dropInterrupted } = await import('./comparisons-repository')
    const [row] = Array.from(await inOrg(() => db.execute(sql`select version_id, older_document_id, older_version_id, page from revision_comparisons where id = ${ids.comparison}::uuid`)))
    const text = (value: unknown) => (value === null || value === undefined ? null : String(value))
    const pair = {
      organizationId: ORG,
      documentId: ids.document,
      versionId: text(row?.version_id),
      olderDocumentId: String(row?.older_document_id),
      olderVersionId: text(row?.older_version_id),
    }
    const pages = async () => (await listPairComparisons(pair)).map((one) => [one.page, one.state, one.reasons.map(({ reason }) => reason).join()])
    const before = await pages()

    await keepInterrupted(pair, 2)
    await keepInterrupted(pair, 2)
    expect(await pages()).toEqual([...before, [Number(row?.page) + 1, 'failed', 'interrupted']])

    await dropInterrupted(pair)
    expect(await pages()).toEqual(before)
  })
})
