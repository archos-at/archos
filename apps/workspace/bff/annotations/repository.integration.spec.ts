/**
 * @vitest-environment node
 *
 * Anmerkungen rows (migration 0138) against a REAL Postgres through the
 * restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/annotations/repository.integration.spec.ts
 *
 * What it proves, each a claim about SQL a mocked handle cannot disagree with:
 *   - numbers run per document, and ten writers at once get ten numbers; a
 *     batch of proposals takes consecutive numbers;
 *   - a change a comparison writes is numbered apart from 1,000,001; the list
 *     holds a document's Anmerkungen and its changes, each up to its cap; a
 *     Fassung brought the changes written on it, and its items leave them out;
 *   - a person's mark is born open and the agent's proposed, and the database
 *     refuses the agent's mark as open without a person who took it over; a
 *     mark the asker asked the agent for is born open with the asker behind it;
 *   - the Fassung a mark was set on comes back by number, and a discarded
 *     version leaves the mark standing; a mark read on a Fassung is refused
 *     once another is current;
 *   - a status move is compare-and-swap: the second of two moves from the same
 *     state finds nothing to move; a carry to a replacing document closes the
 *     source only while it is open and not delegated to the agent; taking a
 *     carry back dismisses the copy with its thread and frees the source to
 *     be carried again;
 *   - the daily reminder reads only marks whose Frist is inside its window;
 *   - a thread comes back in order and goes with its mark;
 *   - one reply is deleted alone, and only while it still says what the caller
 *     read (undo's compare-and-swap); another mark's reply with the same id is
 *     not touched; a reply is reworded the same way, its edit stamped by the
 *     database's clock (migration 0152);
 *   - another organization reads none of them and cannot plant one on this
 *     organization's document;
 *   - a wake of the agent (migration 0139, ADR-0106) is recorded and queued in
 *     the reply's transaction, and a reply that rolls back leaves neither; the
 *     caps count the recorded wakes; a delegation is both columns or neither,
 *     only on an open mark, and the agent's reply leaves it alone.
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) runs it with the other suites.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_annotations_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_annotations_${STAMP}`

describe('the Anmerkungen suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('Anmerkungen against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let wake: typeof import('./wake')
  let wakeIds: typeof import('./wake-ids')
  let takeBack: typeof import('./take-back')
  const ids = { project: '', document: '', second: '', v1: '', v2: '' }

  const inOrg = <T>(organizationId: string, run: () => PromiseLike<T>) =>
    withTenant({ organizationId, userId: USER }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  async function project(organizationId: string, name: string): Promise<string> {
    return first(
      await inOrg(organizationId, () =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${organizationId}, ${name}, ${USER}, ${`proj_ann_${name}_${STAMP}`}) returning id`)
      )
    )
  }

  async function document(projectId: string, filename: string): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${projectId}::uuid, 'project', ${filename}, gen_random_uuid(),
                  ${`proj_ann_${projectId}`}, ${USER}, 'completed', 'clean') returning id`)
      )
    )
  }

  async function version(documentId: string, number: number, state: 'published' | 'superseded'): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into document_versions (organization_id, document_id, project_id, version_number, state, file_id,
                                         content_hash, created_by, approved_by, approved_at)
          values (${ORG}, ${documentId}::uuid, ${ids.project}::uuid, ${number}, ${state}, gen_random_uuid(),
                  ${`sha256:${STAMP}${number}`}, ${USER}, ${USER}, now()) returning id`)
      )
    )
  }

  const mark = (extra: Partial<import('./repository').NewAnnotationValues> = {}) => ({
    page: 1,
    shape: 'point' as const,
    x: 0.5,
    y: 0.5,
    w: null,
    h: null,
    kind: 'hint' as const,
    body: 'Stiegenbreite prüfen',
    basis: null,
    assigneeUserId: null,
    dueOn: null,
    ...extra,
  })

  const insert = (
    documentId: string,
    marks = [mark()],
    extra: Partial<import('./repository').NewAnnotationsInput> = {}
  ) =>
    inOrg(extra.organizationId ?? ORG, () =>
      repo.insertDocumentAnnotations({
        organizationId: ORG,
        documentId,
        versionId: null,
        authorKind: 'person',
        createdBy: USER,
        marks,
        ...extra,
      })
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    wake = await import('./wake')
    wakeIds = await import('./wake-ids')
    takeBack = await import('./take-back')
    ids.project = await project(ORG, 'Wohnbau')
    await project(OTHER_ORG, 'Fremd')
    ids.document = await document(ids.project, 'EG_Grundriss.pdf')
    ids.second = await document(ids.project, 'OG_Grundriss.pdf')
    ids.v1 = await version(ids.document, 1, 'superseded')
    ids.v2 = await version(ids.document, 2, 'published')
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      for (const organizationId of [ORG, OTHER_ORG]) {
        await db.execute(sql`delete from bff_job_queue where lane = ${organizationId}`)
        await db.execute(sql`delete from projects where organization_id = ${organizationId}`)
      }
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('numbers per document, ten writers at once get ten numbers, and a batch takes consecutive ones', async () => {
    await insert(ids.second)
    const rows = await Promise.all(
      Array.from({ length: 10 }, (_, index) => insert(ids.document, [mark({ body: `Mark ${index}` })]))
    )
    expect(
      rows
        .flat()
        .map((row) => row.number)
        .sort((a, b) => a - b)
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

    const batch = await insert(ids.document, [mark({ body: 'a' }), mark({ body: 'b' }), mark({ body: 'c' })], {
      authorKind: 'piloti',
    })
    expect(batch.map((row) => [row.number, row.status, row.authorKind])).toEqual([
      [11, 'proposed', 'piloti'],
      [12, 'proposed', 'piloti'],
      [13, 'proposed', 'piloti'],
    ])
    const second = await inOrg(ORG, () => repo.listDocumentAnnotations(ORG, ids.second))
    expect(second.map((row) => [row.number, row.status])).toEqual([[1, 'open']])
  })

  it('writes a mark read on a Fassung only while that Fassung is still the current one', async () => {
    const { VersionMovedError } = await import('./version-guard')
    const sheet = await document(ids.project, 'DG_Grundriss.pdf')
    const read = await version(sheet, 1, 'superseded')
    const current = await version(sheet, 2, 'published')
    await inOrg(ORG, () => db.execute(sql`update documents set published_version_id = ${current}::uuid where id = ${sheet}::uuid`))

    await expect(insert(sheet, [mark()], { versionId: read, checkedVersionId: read })).rejects.toBeInstanceOf(VersionMovedError)
    const [kept] = await insert(sheet, [mark()], { versionId: current, checkedVersionId: current })
    expect(kept?.versionId).toBe(current)
  })

  it('stores a region, and refuses one off its page', async () => {
    const [region] = await insert(ids.document, [mark({ shape: 'region', x: 0.1, y: 0.2, w: 0.3, h: 0.4 })])
    expect(region).toMatchObject({ shape: 'region', w: 0.3, h: 0.4 })
    await expect(insert(ids.document, [mark({ shape: 'region', x: 0.8, y: 0.2, w: 0.3, h: 0.4 })])).rejects.toThrow()
  })

  it("refuses the agent's mark as the office's own until a person took it over", async () => {
    const [proposal] = await insert(ids.document, [mark()], { authorKind: 'piloti' })
    await expect(
      inOrg(ORG, () => db.execute(sql`update document_annotations set status = 'open' where id = ${proposal.id}::uuid`))
    ).rejects.toThrow()

    const taken = await inOrg(ORG, () =>
      repo.updateDocumentAnnotation(ORG, ids.document, proposal.id, 'proposed', {
        transition: { status: 'open', acceptedBy: USER, acceptedAt: new Date(), closedBy: null, closedAt: null },
      })
    )
    expect(taken).toMatchObject({ status: 'open', acceptedBy: USER })
  })

  it('keeps a measurement with its points and reading through create, list and delete (migration 0259)', async () => {
    const doc = await document(ids.project, `Schnitt_${STAMP}.pdf`)
    const reading = { value: 4, unit: 'm', low: 3.98, high: 4.02, provenance: 'vector_estimated', scaleState: 'estimated' } as const
    const area = { ...reading, value: 12.5, low: 12.3, high: 12.7, unit: 'm2' } as const
    const line = [[0.1, 0.2], [0.4, 0.2]] as [number, number][]
    const corners = [[0.1, 0.2], [0.4, 0.2], [0.4, 0.6]] as [number, number][]
    const [kept] = await insert(doc, [mark({ shape: 'line', x: 0.1, y: 0.2, points: line, reading: reading })])
    await insert(doc, [mark({ shape: 'path', x: 0.1, y: 0.2, points: corners, reading: reading })])
    await insert(doc, [mark({ shape: 'polygon', x: 0.1, y: 0.2, points: corners, reading: area })])

    const listed = await inOrg(ORG, () => repo.listDocumentAnnotations(ORG, doc))
    expect(listed.map((row) => [row.shape, row.points, row.reading, row.w, row.h])).toEqual([
      ['line', line, reading, null, null],
      ['path', corners, reading, null, null],
      ['polygon', corners, area, null, null],
    ])
    const found = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, doc, kept.id))
    expect(found).toMatchObject({ shape: 'line', points: line, reading: reading })

    expect(await inOrg(ORG, () => repo.deleteDocumentAnnotation(ORG, doc, kept.id))).toBe(true)
    const left = await inOrg(ORG, () => repo.listDocumentAnnotations(ORG, doc))
    expect(left.map((row) => row.shape)).toEqual(['path', 'polygon'])
    expect(await inOrg(OTHER_ORG, () => repo.listDocumentAnnotations(OTHER_ORG, doc))).toEqual([])
  })

  it('refuses points that are not the shape’s, and a reading that is not whole (the CHECKs of 0259)', async () => {
    const doc = ids.second
    const reading = { value: 4, unit: 'm', low: 3.98, high: 4.02, provenance: 'vector_estimated', scaleState: 'estimated' } as const
    const two = [[0.1, 0.2], [0.4, 0.2]] as [number, number][]
    const three = [...two, [0.4, 0.6]] as [number, number][]
    const refused = (extra: Parameters<typeof mark>[0]) => expect(insert(doc, [mark(extra)])).rejects.toThrow()
    await refused({ points: two })
    await refused({ shape: 'region', w: 0.2, h: 0.2, points: two })
    await refused({ reading: reading })
    await refused({ shape: 'line', points: null })
    await refused({ shape: 'line', points: three })
    await refused({ shape: 'polygon', points: two })
    await refused({ shape: 'path', points: Array.from({ length: 61 }, (_, index) => [index / 100, 0.5] as [number, number]) })
    await refused({ shape: 'line', points: [[0.1, 0.2], [1.4, 0.2]] })
    await refused({ shape: 'line', points: [[0.1, 0.2], [0.4, 0.2, 0.3]] as unknown as [number, number][] })
    await refused({ shape: 'line', points: [[0.1, 0.2], ['0.4', 0.2]] as unknown as [number, number][] })
    await refused({ shape: 'line', points: { 0: [0.1, 0.2] } as unknown as [number, number][] })
    await refused({ shape: 'line', points: two, w: 0.1, h: 0.1 })
    await refused({ shape: 'line', points: two, reading: { ...reading, low: 4.1 } })
    await refused({ shape: 'line', points: two, reading: { ...reading, unit: 'm2' } })
    await refused({ shape: 'polygon', points: three, reading: reading })
    await refused({ shape: 'line', points: two, reading: { ...reading, provenance: 'guessed' } as never })
    await refused({ shape: 'line', points: two, reading: { value: 4, unit: 'm' } as never })
    const [bare] = await insert(doc, [mark({ shape: 'path', x: 0.1, y: 0.2, points: three })])
    expect(bare).toMatchObject({ shape: 'path', reading: null })
  })

  it('refuses a finding the CHECKs of 0286 do not allow', async () => {
    const doc = ids.second
    const group = '7d1b2c3e-0000-4000-8000-00000000a286'
    const refused = (extra: Parameters<typeof mark>[0]) => expect(insert(doc, [mark(extra)])).rejects.toThrow()
    await refused({ finding: 'broken' as never, findingGroupId: group })
    await refused({ finding: 'deviation', findingGroupId: null })
    await refused({ findingGroupId: group })
    await refused({ finding: 'not_read', findingGroupId: group })
    await refused({ shape: 'line', points: [[0.1, 0.2], [0.4, 0.2]], finding: 'deviation', findingGroupId: group })
    const [area] = await insert(doc, [
      mark({ shape: 'region', x: 0.1, y: 0.1, w: 0.2, h: 0.2, finding: 'not_read', findingGroupId: group }),
    ])
    expect(area).toMatchObject({ finding: 'not_read', findingGroupId: group })
  })

  it('finds the other marks of a finding’s group across documents, and not those a carry replaced (0286)', async () => {
    const group = '7d1b2c3e-0000-4000-8000-00000000b286'
    const plan = await document(ids.project, `FloorPlan_${STAMP}.pdf`)
    const elevation = await document(ids.project, `Elevation_${STAMP}.pdf`)
    const [onPlan] = await insert(plan, [mark({ finding: 'deviation', findingGroupId: group, basis: 'required 1.20 m' })])
    const [onElevation] = await insert(elevation, [mark({ finding: 'deviation', findingGroupId: group })])
    await insert(elevation, [mark({ body: 'no finding' })])

    const siblings = await inOrg(ORG, () => repo.listFindingSiblings(ORG, [group]))
    expect(siblings.map((entry) => [entry.documentId, entry.annotationId, entry.number, entry.page])).toEqual([
      [plan, onPlan.id, onPlan.number, 1],
      [elevation, onElevation.id, onElevation.number, 1],
    ])
    expect(await inOrg(OTHER_ORG, () => repo.listFindingSiblings(OTHER_ORG, [group]))).toEqual([])

    const carried = await inOrg(ORG, () =>
      repo.carryAnnotationToDocument({
        organizationId: ORG,
        source: onElevation,
        target: { documentId: elevation, versionId: null },
        values: { mentions: [], assigneeUserId: null },
        closedBy: USER,
      })
    )
    expect(carried).toMatchObject({ finding: 'deviation', findingGroupId: group })
    const after = await inOrg(ORG, () => repo.listFindingSiblings(ORG, [group]))
    expect(after.map((entry) => entry.annotationId)).toEqual([onPlan.id, carried?.id])
  })

  it('sets a mark the asker asked the agent for open, with the asker behind it, and closes it in their name', async () => {
    const [row] = await insert(ids.document, [mark()], { authorKind: 'piloti', acceptedBy: USER })
    expect(row).toMatchObject({ status: 'open', authorKind: 'piloti', createdBy: USER, acceptedBy: USER })
    expect(row.acceptedAt).toBeInstanceOf(Date)

    const resolved = await inOrg(ORG, () =>
      repo.updateDocumentAnnotation(ORG, ids.document, row.id, 'open', {
        transition: { status: 'resolved', closedBy: USER, closedAt: new Date() },
      })
    )
    expect(resolved).toMatchObject({ status: 'resolved', closedBy: USER, acceptedBy: USER })

    await expect(
      inOrg(ORG, () =>
        db.execute(sql`
          update document_annotations
          set status = 'open', closed_by = null, closed_at = null, accepted_by = null, accepted_at = null
          where id = ${row.id}::uuid`)
      )
    ).rejects.toThrow()
  })

  it('moves a status by compare and swap: the second move from the same state finds nothing', async () => {
    const [row] = await insert(ids.document)
    const resolve = () =>
      inOrg(ORG, () =>
        repo.updateDocumentAnnotation(ORG, ids.document, row.id, 'open', {
          transition: { status: 'resolved', closedBy: USER, closedAt: new Date() },
        })
      )
    expect(await resolve()).toMatchObject({ status: 'resolved' })
    expect(await resolve()).toBeNull()
    await expect(
      inOrg(ORG, () =>
        db.execute(sql`update document_annotations set closed_by = null, closed_at = null where id = ${row.id}::uuid`)
      )
    ).rejects.toThrow()
  })

  it('reads the Fassung number it was set on, and keeps the mark when that version goes', async () => {
    const [onOld] = await insert(ids.document, [mark()], { versionId: ids.v1 })
    const [onNew] = await insert(ids.document, [mark()], { versionId: ids.v2 })
    expect((await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, onOld.id)))?.revisionNumber).toBe(1)
    expect((await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, onNew.id)))?.revisionNumber).toBe(2)

    await inOrg(ORG, () => db.execute(sql`delete from document_versions where id = ${ids.v1}::uuid`))
    const after = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, onOld.id))
    expect(after).toMatchObject({ versionId: null, revisionNumber: null })
  })

  it('carries a mark to the current Fassung in place, once: compared against the Fassung it was read on', async () => {
    const [row] = await insert(ids.document, [mark()], { versionId: ids.v2 })
    const restored = await version(ids.document, 7, 'superseded')
    await inOrg(ORG, () => db.execute(sql`update document_annotations set version_id = ${restored}::uuid where id = ${row.id}::uuid`))
    const carry = () =>
      inOrg(ORG, () =>
        repo.updateDocumentAnnotation(ORG, ids.document, row.id, 'open', { revision: { from: restored, to: ids.v2 } })
      )
    expect(await carry()).toMatchObject({ versionId: ids.v2, number: row.number })
    expect(await carry()).toBeNull()
    expect((await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, row.id)))?.revisionNumber).toBe(2)
  })

  const changeAt = (foundAt: number) =>
    mark({
      shape: 'region',
      w: 0.1,
      h: 0.05,
      kind: 'change',
      body: 'Tür 80 → 90 cm',
      change: { revision: 2, guard: 'dimension', kind: 'value', area: 'Flur', before: '80', after: '90' },
      foundAt,
    })

  it('numbers a change a comparison writes apart, from 1,000,001, so it takes none of the sheet’s Anmerkung numbers', async () => {
    const sheet = await document(ids.project, `Aenderungen_${STAMP}.pdf`)
    const [first] = await insert(sheet, [mark({ body: 'Erste' })])
    const changes = await insert(sheet, [changeAt(0), changeAt(1)], { authorKind: 'agent' })
    const [second] = await insert(sheet, [mark({ body: 'Zweite' })])

    expect([first?.number, ...changes.map((row) => row.number), second?.number]).toEqual([1, 1_000_001, 1_000_002, 2])
    expect(changes.map((row) => row.status)).toEqual(['open', 'open'])
  })

  it('lists every row of a document at its caps: a full list of changes stays whole beside the Anmerkungen it follows', async () => {
    const sheet = await document(ids.project, `Volle_Liste_${STAMP}.pdf`)
    await insert(sheet, Array.from({ length: 150 }, (_, index) => mark({ body: `Anmerkung ${index}` })))
    await insert(sheet, Array.from({ length: 400 }, (_, index) => changeAt(index)), { authorKind: 'agent' })

    const listed = await inOrg(ORG, () => repo.listDocumentAnnotations(ORG, sheet))

    expect(listed.filter((row) => row.kind !== 'change')).toHaveLength(150)
    expect(listed.filter((row) => row.kind === 'change').map((row) => row.number)).toEqual(
      Array.from({ length: 400 }, (_, index) => 1_000_001 + index)
    )
  })

  it('lists a Fassung’s items as the Anmerkungen alone, never the changes a comparison wrote on it', async () => {
    const sheets = await import('@/lib/documents/sheet-revisions-repository')
    const sheet = await document(ids.project, `Fassungen_${STAMP}.pdf`)
    const older = await version(sheet, 1, 'superseded')
    const newer = await version(sheet, 2, 'published')
    const [anmerkung] = await insert(sheet, [mark({ body: 'Brüstung' })], { versionId: older })
    await insert(sheet, [changeAt(0), changeAt(1), changeAt(2)], { versionId: newer, authorKind: 'agent' })

    const items = await inOrg(ORG, () => sheets.listRevisionItems(ORG, sheet))

    expect(items.map((row) => row.id)).toEqual([anmerkung?.id])
  })

  it('carries a mark of a replaced document as a linked mark under its own number, closes the original, and refuses a second copy', async () => {
    const replacing = await document(ids.project, `Index_C_${STAMP}.pdf`)
    const [source] = await insert(ids.document, [mark({ assigneeUserId: USER, dueOn: '2026-10-24', body: 'Brüstung' })])
    const carry = () =>
      inOrg(ORG, () =>
        repo.carryAnnotationToDocument({
          organizationId: ORG,
          source,
          target: { documentId: replacing, versionId: null },
          values: { mentions: [], assigneeUserId: USER },
          closedBy: USER,
        })
      )

    const copy = await carry()
    expect(copy).toMatchObject({
      documentId: replacing,
      number: source.number,
      status: 'open',
      body: 'Brüstung',
      assigneeUserId: USER,
      dueOn: '2026-10-24',
      carriedFromId: source.id,
    })
    const original = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, source.id))
    expect(original).toMatchObject({ status: 'resolved', closedBy: USER })
    expect(original?.carriedTo).toEqual({ annotationId: copy?.id, documentId: replacing, number: source.number })
    const linked = await inOrg(ORG, () => repo.listDocumentAnnotations(ORG, replacing))
    expect(linked[0]?.carriedFrom).toEqual({ annotationId: source.id, documentId: ids.document, number: source.number })
    const [setOnReplacing] = await insert(replacing, [mark({ body: 'Neu auf Index C' })])
    expect(setOnReplacing?.number).toBe(source.number + 1)

    expect(await carry()).toBeNull()
    await inOrg(ORG, () =>
      db.execute(sql`update document_annotations set status = 'open', closed_by = null, closed_at = null where id = ${source.id}::uuid`)
    )
    await expect(carry()).rejects.toBeInstanceOf(repo.AlreadyCarriedError)

    await inOrg(ORG, () => repo.deleteDocumentAnnotation(ORG, ids.document, source.id))
    const orphan = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, replacing, String(copy?.id)))
    expect(orphan).toMatchObject({ carriedFromId: null, carriedFrom: null, status: 'open' })
  })

  it('carries a mark with its title and whether it is done, as a carry in place keeps them', async () => {
    const replacing = await document(ids.project, `Index_D_erledigt_${STAMP}.pdf`)
    const [set] = await insert(ids.document, [mark({ body: 'Attika zu niedrig', title: 'Attika' })])
    const done = { doneBy: USER, doneAt: new Date('2026-10-20T08:00:00Z'), doneHow: 'changed' as const, doneIn: 'Blatt 3', sentAt: null }
    const source = await inOrg(ORG, () => repo.updateDocumentAnnotation(ORG, ids.document, set.id, 'open', { done }))
    if (!source) throw new Error('the mark was not marked done')

    const copy = await inOrg(ORG, () =>
      repo.carryAnnotationToDocument({
        organizationId: ORG,
        source,
        target: { documentId: replacing, versionId: null },
        values: { mentions: [], assigneeUserId: null },
        closedBy: USER,
      })
    )

    expect(copy).toMatchObject({ title: 'Attika', status: 'open', ...done })
  })

  it('keeps each carried number but one the replacing document gave before the link, which takes the next above both', async () => {
    const replaced = await document(ids.project, `Index_B_Nummern_${STAMP}.pdf`)
    const replacing = await document(ids.project, `Index_C_Nummern_${STAMP}.pdf`)
    const [own] = await insert(replacing, [mark({ body: 'Auf C vor der Verknüpfung' })])
    const [one, two] = await insert(replaced, [mark({ body: 'Eins' }), mark({ body: 'Zwei' })])
    await inOrg(ORG, () => repo.keepNumbersAboveReplaced(ORG, replaced, replacing))
    const carry = (source: Awaited<ReturnType<typeof insert>>[number]) =>
      inOrg(ORG, () =>
        repo.carryAnnotationToDocument({
          organizationId: ORG,
          source,
          target: { documentId: replacing, versionId: null },
          values: { mentions: [], assigneeUserId: null },
          closedBy: USER,
        })
      )

    const carriedOne = await carry(one)
    const carriedTwo = await carry(two)
    const [setAfter] = await insert(replacing, [mark({ body: 'Auf C nach den Übernahmen' })])

    expect([own?.number, one?.number, two?.number]).toEqual([1, 1, 2])
    expect([carriedOne?.number, carriedTwo?.number, setAfter?.number]).toEqual([3, 2, 4])
  })

  it('takes a carried copy back without deleting it: dismissed in the presser’s name with its thread, the original open and free to carry again', async () => {
    const { undoAcross } = await import('./carry-repository')
    const replacing = await document(ids.project, `Index_E_${STAMP}.pdf`)
    const [source] = await insert(ids.document, [mark({ body: 'Geländer' })])
    const carry = () =>
      inOrg(ORG, () =>
        repo.carryAnnotationToDocument({
          organizationId: ORG,
          source,
          target: { documentId: replacing, versionId: null },
          values: { mentions: [], assigneeUserId: null },
          closedBy: USER,
        })
      )
    const copy = (await carry())!
    expect(copy.number).toBe(source.number)
    await inOrg(ORG, () =>
      db.execute(sql`update document_annotations set carry_place = 'placed', done_by = ${USER}, done_at = now(), done_how = 'changed', delegated_by = ${USER}, delegated_at = now() where id = ${copy.id}::uuid`)
    )
    await inOrg(ORG, () => repo.insertAnnotationReply({ organizationId: ORG, annotationId: copy.id, authorKind: 'person', body: 'Passt so.', createdBy: USER }))

    expect(await inOrg(ORG, () => undoAcross(copy, source.id, USER))).toBe(true)

    const kept = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, replacing, copy.id))
    expect(kept).toMatchObject({ status: 'dismissed', closedBy: USER, carriedFromId: source.id, carryUndone: true })
    expect(kept?.replies.map((reply) => reply.body)).toEqual(['Passt so.'])
    const reopened = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, source.id))
    expect(reopened).toMatchObject({ status: 'open', closedBy: null, carriedTo: null })
    expect(await inOrg(ORG, () => undoAcross(copy, source.id, USER))).toBe(false)
    expect(await carry()).toMatchObject({ documentId: replacing, number: source.number + 1, status: 'open', carriedFromId: source.id })
  })

  it('carries no mark delegated to the agent after the service read it: the close finds nothing, and nothing is set on the target', async () => {
    const replacing = await document(ids.project, `Index_D_${STAMP}.pdf`)
    const [source] = await insert(ids.document, [mark({ body: 'Geländer' })])
    await inOrg(ORG, () =>
      repo.updateDocumentAnnotation(ORG, ids.document, source.id, 'open', {
        delegation: { delegatedBy: USER, delegatedAt: new Date() },
      })
    )

    const carried = await inOrg(ORG, () =>
      repo.carryAnnotationToDocument({
        organizationId: ORG,
        source,
        target: { documentId: replacing, versionId: null },
        values: { mentions: [], assigneeUserId: null },
        closedBy: USER,
      })
    )

    expect(carried).toBeNull()
    expect(await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, source.id))).toMatchObject({
      status: 'open',
      delegatedBy: USER,
    })
    expect(await inOrg(ORG, () => repo.listDocumentAnnotations(ORG, replacing))).toEqual([])
  })

  it('finds the marks whose Frist is near or recently past for the daily reminder: open, with a Zuständige, by id', async () => {
    const dated = await document(ids.project, `Frist_${STAMP}.pdf`)
    const [soon, past, later, nobody, closed, stale] = await insert(dated, [
      mark({ assigneeUserId: USER, dueOn: '2026-10-18', body: 'morgen' }),
      mark({ assigneeUserId: USER, dueOn: '2026-10-10', body: 'vorbei' }),
      mark({ assigneeUserId: USER, dueOn: '2026-11-30', body: 'später' }),
      mark({ assigneeUserId: null, dueOn: '2026-10-12', body: 'niemand' }),
      mark({ assigneeUserId: USER, dueOn: '2026-10-12', body: 'erledigt' }),
      mark({ assigneeUserId: USER, dueOn: '2026-10-09', body: 'längst vorbei' }),
    ])
    const window = { from: '2026-10-10', through: '2026-10-18' }
    await inOrg(ORG, () =>
      repo.updateDocumentAnnotation(ORG, dated, closed.id, 'open', {
        transition: { status: 'resolved', closedBy: USER, closedAt: new Date() },
      })
    )
    const due = await import('./due-repository')

    const page = await due.listDueMarksPage(ORG, window, null, 100)
    const onDated = page.filter((row) => row.documentId === dated)
    expect(onDated.map((row) => row.body).sort()).toEqual(['morgen', 'vorbei'])
    expect(onDated.find((row) => row.id === soon.id)).toMatchObject({
      assigneeUserId: USER,
      dueOn: '2026-10-18',
      number: soon.number,
      document: { id: dated, scope: 'project', projectId: ids.project },
    })
    expect(page.map((row) => row.id)).toEqual([...page.map((row) => row.id)].sort())
    expect(page.some((row) => [later.id, nobody.id, closed.id, stale.id].includes(row.id))).toBe(false)

    const after = await due.listDueMarksPage(ORG, window, [soon.id, past.id].sort()[0], 100)
    expect(after.map((row) => row.id)).not.toContain([soon.id, past.id].sort()[0])

    const organizations = await withPlatformAccess('test: the due sweep finds its organizations', () =>
      due.listOrganizationsWithDueMarks(window, '2026-10-17', 1000)
    )
    expect(organizations).toContain(ORG)
    expect(organizations).not.toContain(OTHER_ORG)
    expect(new Set(organizations).size).toBe(organizations.length)
    const laterWindow = await withPlatformAccess('test: the due sweep skips stale marks', () =>
      due.listOrganizationsWithDueMarks({ from: '2026-12-01', through: '2026-12-02' }, '2026-12-01', 1000)
    )
    expect(laterWindow).not.toContain(ORG)
  })

  it('keeps a thread in order, touches the mark, and lets the thread go with its mark', async () => {
    const [row] = await insert(ids.document)
    for (const body of ['Erste', 'Zweite', 'Dritte']) {
      await inOrg(ORG, () =>
        repo.insertAnnotationReply({ organizationId: ORG, annotationId: row.id, authorKind: 'person', body, createdBy: USER })
      )
    }
    const found = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, row.id))
    expect(found?.replies.map((reply) => reply.body)).toEqual(['Erste', 'Zweite', 'Dritte'])
    expect(found!.updatedAt.getTime()).toBeGreaterThan(row.updatedAt.getTime())

    await inOrg(ORG, () => repo.deleteDocumentAnnotation(ORG, ids.document, row.id))
    const left = await inOrg(ORG, () =>
      db.execute<{ n: number }>(
        sql`select count(*)::int as n from document_annotation_replies where annotation_id = ${row.id}::uuid`
      )
    )
    expect(Number(Array.from(left)[0]?.n)).toBe(0)
  })

  it('keeps whom a mark and a reply mention, changes them with the body, and refuses more than one message may name', async () => {
    const anna = { targetId: 'user_anna', display: 'Anna Berger' }
    const ben = { targetId: 'user_ben', display: 'Ben Gruber' }
    const [row] = await insert(ids.document, [mark({ body: '@Anna Berger prüfen', mentions: [anna] })])
    expect(row.mentions).toEqual([anna])
    const [plain] = await insert(ids.document)
    expect(plain.mentions).toEqual([])

    await inOrg(ORG, () =>
      repo.insertAnnotationReply({
        organizationId: ORG,
        annotationId: row.id,
        authorKind: 'person',
        body: '@Ben Gruber auch?',
        createdBy: USER,
        mentions: [ben],
      })
    )
    await inOrg(ORG, () =>
      repo.updateDocumentAnnotation(ORG, ids.document, row.id, 'open', { body: '@Ben Gruber prüfen', mentions: [ben] })
    )
    const found = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, row.id))
    expect(found?.mentions).toEqual([ben])
    expect(found?.replies.map((reply) => reply.mentions)).toEqual([[ben]])

    const eleven = Array.from({ length: 11 }, (_, index) => ({ targetId: `user_${index}`, display: `P${index}` }))
    await expect(
      inOrg(ORG, () =>
        repo.updateDocumentAnnotation(ORG, ids.document, row.id, 'open', { body: 'zu viele', mentions: eleven })
      )
    ).rejects.toThrow()
  })

  it('deletes one reply alone, and only while its body is what the caller read', async () => {
    const [row] = await insert(ids.document)
    const [other] = await insert(ids.document)
    const post = (annotationId: string, body: string) =>
      inOrg(ORG, () =>
        repo.insertAnnotationReply({ organizationId: ORG, annotationId, authorKind: 'piloti', body, createdBy: USER })
      )
    const keep = await post(row.id, 'Bleibt')
    const gone = await post(row.id, 'Geht')
    const elsewhere = await post(other.id, 'Anderswo')
    const bodies = async (annotationId: string) =>
      (await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, annotationId)))?.replies.map((reply) => reply.body)

    expect(await inOrg(ORG, () => repo.deleteAnnotationReply(ORG, row.id, gone.id, 'Anders'))).toBe(false)
    expect(await inOrg(ORG, () => repo.deleteAnnotationReply(ORG, row.id, elsewhere.id))).toBe(false)
    expect(await inOrg(OTHER_ORG, () => repo.deleteAnnotationReply(OTHER_ORG, row.id, gone.id))).toBe(false)
    expect(await bodies(row.id)).toEqual(['Bleibt', 'Geht'])

    expect(await inOrg(ORG, () => repo.deleteAnnotationReply(ORG, row.id, gone.id, 'Geht'))).toBe(true)
    expect(await inOrg(ORG, () => repo.deleteAnnotationReply(ORG, row.id, gone.id))).toBe(false)
    expect(await bodies(row.id)).toEqual(['Bleibt'])
    expect(await bodies(other.id)).toEqual(['Anderswo'])
    expect(keep.id).not.toBe(gone.id)
  })

  it('rewords one reply only while it says what the caller read, stamping the edit by the database clock', async () => {
    const [row] = await insert(ids.document)
    const reply = await inOrg(ORG, () =>
      repo.insertAnnotationReply({ organizationId: ORG, annotationId: row.id, authorKind: 'person', body: 'Vorher', createdBy: USER })
    )
    expect(reply.editedAt).toBeNull()
    const mentions = [{ targetId: 'user_anna', display: 'Anna Berger' }]

    expect(
      await inOrg(ORG, () => repo.updateAnnotationReply(ORG, row.id, reply.id, 'Anders', { body: 'Nachher', mentions }))
    ).toBeNull()
    expect(
      await inOrg(OTHER_ORG, () => repo.updateAnnotationReply(OTHER_ORG, row.id, reply.id, 'Vorher', { body: 'Nachher', mentions }))
    ).toBeNull()

    const edited = await inOrg(ORG, () =>
      repo.updateAnnotationReply(ORG, row.id, reply.id, 'Vorher', { body: 'Nachher', mentions })
    )
    expect(edited).toMatchObject({ body: 'Nachher', mentions })
    expect(edited?.editedAt).toBeInstanceOf(Date)
    expect(edited!.editedAt!.getTime()).toBeGreaterThanOrEqual(reply.createdAt.getTime())
    expect(
      await inOrg(ORG, () => repo.updateAnnotationReply(ORG, row.id, reply.id, 'Vorher', { body: 'Zweite', mentions: [] }))
    ).toBeNull()
    const [stored] = (await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, row.id)))?.replies ?? []
    expect(stored).toMatchObject({ body: 'Nachher', mentions })
    expect(stored?.editedAt).toBeInstanceOf(Date)
  })

  it('shows another organization none of them, and refuses one planted on this document', async () => {
    expect(await inOrg(OTHER_ORG, () => repo.listDocumentAnnotations(OTHER_ORG, ids.document))).toEqual([])
    const leaked = await inOrg(OTHER_ORG, () =>
      db.execute<{ n: number }>(
        sql`select (select count(*) from document_annotations) + (select count(*) from document_annotation_replies) as n`
      )
    )
    expect(Number(Array.from(leaked)[0]?.n)).toBe(0)

    await expect(insert(ids.document, [mark()], { organizationId: OTHER_ORG })).rejects.toThrow()
  })

  it('tallies the live marks of a listing page in one query, what is the reader’s, and nothing of a held upload', async () => {
    const { memberReader, REVIEWER_READER } = await import('@/lib/documents/visibility')
    const UPLOADER = `${USER}_uploader`
    const clean = await document(ids.project, 'Tally_Schnitt.pdf')
    const held = first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${ids.project}::uuid, 'project', 'Tally_gehalten.pdf', gen_random_uuid(),
                  ${`proj_ann_${ids.project}`}, ${UPLOADER}, 'quarantined', 'quarantined') returning id`)
      )
    )
    await insert(clean, [mark(), mark({ assigneeUserId: USER })])
    await insert(clean, [mark({ assigneeUserId: USER })], { authorKind: 'piloti' })
    const closed = await insert(clean, [mark({ assigneeUserId: USER }), mark()])
    for (const [row, status] of [
      [closed[0], 'resolved'],
      [closed[1], 'dismissed'],
    ] as const) {
      await inOrg(ORG, () =>
        repo.updateDocumentAnnotation(ORG, clean, row.id, 'open', {
          transition: { status, closedBy: USER, closedAt: new Date() },
        })
      )
    }
    await insert(held, [mark({ assigneeUserId: USER })], { createdBy: UPLOADER })

    const tally = (reader: Parameters<typeof repo.tallyLiveMarks>[2], organizationId = ORG) =>
      inOrg(organizationId, () => repo.tallyLiveMarks(organizationId, [clean, held, ids.second], reader, USER))

    const member = await tally(memberReader(USER))
    expect(member.get(clean)).toEqual({ open: 2, proposed: 1, forYou: 1 })
    expect(member.has(held)).toBe(false)
    const second = member.get(ids.second)
    expect((second?.open ?? 0) + (second?.proposed ?? 0)).toBeGreaterThan(0)
    expect((await tally(memberReader(UPLOADER))).get(held)).toEqual({ open: 1, proposed: 0, forYou: 1 })
    expect((await tally(REVIEWER_READER)).get(held)).toEqual({ open: 1, proposed: 0, forYou: 1 })
    expect(await inOrg(OTHER_ORG, () => repo.tallyLiveMarks(OTHER_ORG, [clean, held], memberReader(USER), USER))).toEqual(
      new Map()
    )
  })

  it('counts „für Sie“ as the review’s predicate says, case for case', async () => {
    const { memberReader } = await import('@/lib/documents/visibility')
    const { isForReader, isLive } = await import('./types')
    const { FOR_READER_CASES } = await import('@/test-utils/marks-for-reader')
    const COLLEAGUE = `${USER}_colleague`
    const MEASURED_LINE = [[0.1, 0.2], [0.4, 0.2]] as [number, number][]
    const MEASURED = { value: 4, unit: 'm', low: 3.98, high: 4.02, provenance: 'vector_estimated', scaleState: 'estimated' } as const
    const person = (who: 'reader' | 'colleague') => (who === 'reader' ? USER : COLLEAGUE)
    const placed: Array<{ given: (typeof FOR_READER_CASES)[number]; documentId: string }> = []
    for (const [index, given] of FOR_READER_CASES.entries()) {
      const documentId = await document(ids.project, `FuerSie_${index}.pdf`)
      const measured = given.shape ? { shape: given.shape, x: 0.1, y: 0.2, points: MEASURED_LINE, reading: MEASURED } : {}
      const [row] = await insert(documentId, [mark({ assigneeUserId: given.assignee ? person(given.assignee) : null, ...measured })], {
        authorKind: given.authorKind,
        createdBy: person(given.setBy),
        ...(given.authorKind === 'piloti' && given.status !== 'proposed' ? { acceptedBy: COLLEAGUE } : {}),
      })
      if (given.status === 'resolved' || given.status === 'dismissed') {
        await inOrg(ORG, () =>
          repo.updateDocumentAnnotation(ORG, documentId, row.id, 'open', {
            transition: { status: given.status, closedBy: USER, closedAt: new Date() },
          })
        )
      }
      placed.push({ given, documentId })
    }

    const tally = await inOrg(ORG, () =>
      repo.tallyLiveMarks(ORG, placed.map((entry) => entry.documentId), memberReader(USER), USER)
    )
    for (const { given, documentId } of placed) {
      const [stored] = await inOrg(ORG, () => repo.listDocumentAnnotations(ORG, documentId))
      if (!stored) throw new Error(`no mark stored for „${given.name}“`)
      expect(stored.status, given.name).toBe(given.status)
      expect(isForReader(stored, USER), given.name).toBe(given.forReader)
      expect(isLive(stored) && isForReader(stored, USER), given.name).toBe(given.counted)
      expect(tally.get(documentId)?.forYou ?? 0, given.name).toBe(given.counted ? 1 : 0)
    }
  })

  describe('waking the agent (migration 0139)', () => {
    const count = async (query: ReturnType<typeof sql>) =>
      Number(Array.from(await inOrg(ORG, () => db.execute<{ n: number }>(query)))[0]?.n)
    const event = (annotationId: string, eventId: string) => ({
      organizationId: ORG,
      documentId: ids.document,
      annotationId,
      trigger: 'thread_mention' as const,
      eventId,
      actor: { userId: USER, email: null },
    })

    it('records the wake and queues its job in the reply’s transaction, under one id', async () => {
      const [row] = await insert(ids.document)
      const reply = await inOrg(ORG, () =>
        repo.insertAnnotationReply(
          { organizationId: ORG, annotationId: row.id, authorKind: 'person', body: '@Agent?', createdBy: USER, addressesAgent: true },
          async (tx, inserted) => {
            await wake.enqueueWake(tx, event(row.id, inserted.id))
          }
        )
      )
      expect(reply.addressesAgent).toBe(true)
      const id = wakeIds.wakeTurnId(reply.id)
      expect(await count(sql`select count(*)::int as n from agent_wakes where id = ${id}::uuid and status = 'queued'`)).toBe(1)
      expect(
        await count(sql`select count(*)::int as n from bff_job_queue where job_id = ${id}::uuid and kind = 'piloti_wake'`)
      ).toBe(1)
    })

    it('leaves no wake and no job when the reply rolls back', async () => {
      const [row] = await insert(ids.document)
      let wakeId = ''
      await expect(
        inOrg(ORG, () =>
          repo.insertAnnotationReply(
            { organizationId: ORG, annotationId: row.id, authorKind: 'person', body: '@Agent?', createdBy: USER, addressesAgent: true },
            async (tx, inserted) => {
              wakeId = wakeIds.wakeTurnId(inserted.id)
              await wake.enqueueWake(tx, event(row.id, inserted.id))
              throw new Error('the write failed after the wake was enqueued')
            }
          )
        )
      ).rejects.toThrow(/after the wake/)
      expect(wakeId).not.toBe('')
      expect(await count(sql`select count(*)::int as n from agent_wakes where id = ${wakeId}::uuid`)).toBe(0)
      expect(await count(sql`select count(*)::int as n from bff_job_queue where job_id = ${wakeId}::uuid`)).toBe(0)
      expect(await count(sql`select count(*)::int as n from document_annotation_replies where annotation_id = ${row.id}::uuid`)).toBe(0)
    })

    it('counts the wakes it let through against the cap, and records the one it held', async () => {
      const [row] = await insert(ids.document)
      const limits = { perMarkHour: 2, perPersonDay: 50 }
      const outcomes = []
      for (const n of [1, 2, 3]) {
        outcomes.push(
          await inOrg(ORG, () => db.transaction((tx) => wake.enqueueWake(tx, event(row.id, `cap-${STAMP}-${n}`), { limits })))
        )
      }
      expect(outcomes.map((outcome) => outcome.outcome)).toEqual(['queued', 'queued', 'suppressed'])
      expect(
        await count(sql`select count(*)::int as n from agent_wakes where annotation_id = ${row.id}::uuid and status = 'suppressed' and reason = 'cap:mark-hour' and settled_at is not null`)
      ).toBe(1)
      const again = await inOrg(ORG, () => db.transaction((tx) => wake.enqueueWake(tx, event(row.id, `cap-${STAMP}-1`), { limits: { perMarkHour: 9, perPersonDay: 50 } })))
      expect(again.outcome).toBe('queued')
      expect(await count(sql`select count(*)::int as n from agent_wakes where annotation_id = ${row.id}::uuid`)).toBe(3)
    })

    it('refuses a wake record that says it did not start without saying why', async () => {
      const [row] = await insert(ids.document)
      await expect(
        inOrg(ORG, () =>
          db.execute(sql`
            insert into agent_wakes (id, organization_id, document_id, annotation_id, trigger_kind, event_id, actor_user_id, status, settled_at)
            values (gen_random_uuid(), ${ORG}, ${ids.document}::uuid, ${row.id}::uuid, 'thread_mention', 'e', ${USER}, 'refused', now())`)
        )
      ).rejects.toThrow()
    })

    it('keeps a delegation whole, on an open mark only, and a reply of the agent’s does not hand it back', async () => {
      const [row] = await insert(ids.document)
      const delegated = await inOrg(ORG, () =>
        repo.updateDocumentAnnotation(ORG, ids.document, row.id, 'open', {
          delegation: { delegatedBy: USER, delegatedAt: new Date() },
        })
      )
      expect(delegated).toMatchObject({ delegatedBy: USER })
      await expect(
        inOrg(ORG, () => db.execute(sql`update document_annotations set delegated_at = null where id = ${row.id}::uuid`))
      ).rejects.toThrow()
      await expect(
        inOrg(ORG, () =>
          db.execute(sql`update document_annotations set status = 'resolved', closed_by = ${USER}, closed_at = now() where id = ${row.id}::uuid`)
        )
      ).rejects.toThrow()

      await inOrg(ORG, () =>
        repo.insertAnnotationReply({
          organizationId: ORG,
          annotationId: row.id,
          authorKind: 'piloti',
          body: 'Erledigt.',
          createdBy: USER,
        })
      )
      const after = await inOrg(ORG, () => repo.findDocumentAnnotation(ORG, ids.document, row.id))
      expect(after).toMatchObject({ delegatedBy: USER, delegatedAt: expect.any(Date) })
    })

    it('queues the stop of a started delegation wake in the delete’s transaction, before the wake goes with its mark', async () => {
      const [row] = await insert(ids.document)
      const delegatedAt = new Date()
      await inOrg(ORG, () =>
        repo.updateDocumentAnnotation(
          ORG,
          ids.document,
          row.id,
          'open',
          { delegation: { delegatedBy: USER, delegatedAt } },
          async (tx) => {
            await wake.enqueueWake(tx, {
              ...event(row.id, wakeIds.delegationEventId(row.id, delegatedAt)),
              trigger: 'assigned',
            })
          }
        )
      )
      await inOrg(ORG, () =>
        db.execute(sql`update agent_wakes set status = 'started', settled_at = now() where annotation_id = ${row.id}::uuid`)
      )

      await inOrg(ORG, () =>
        repo.deleteDocumentAnnotation(ORG, ids.document, row.id, async (tx) => {
          await takeBack.readTakeBack(
            tx,
            { organizationId: ORG, documentId: ids.document, annotationId: row.id, delegatedAt },
            { stopTurn: true }
          )
        })
      )

      expect(await count(sql`select count(*)::int as n from agent_wakes where annotation_id = ${row.id}::uuid`)).toBe(0)
      expect(
        await count(
          sql`select count(*)::int as n from bff_job_queue where kind = 'piloti_wake_stop' and payload->>'annotationId' = ${row.id}`
        )
      ).toBe(1)
    })

    it('shows another organization none of the wakes', async () => {
      const leaked = await inOrg(OTHER_ORG, () =>
        db.execute<{ n: number }>(sql`select count(*)::int as n from agent_wakes`)
      )
      expect(Number(Array.from(leaked)[0]?.n)).toBe(0)
    })
  })
})
