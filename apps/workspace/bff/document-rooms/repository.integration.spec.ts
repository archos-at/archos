/**
 * @vitest-environment node
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_rooms_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_rooms_${STAMP}`
const UPLOADER = `${USER}_uploader`

describe('the document rooms suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('document rooms against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let readers: typeof import('@/lib/documents/visibility')
  const ids = { project: '', document: '', held: '', version: '', heldVersion: '' }

  const inOrg = <T>(organizationId: string, run: () => PromiseLike<T>) =>
    withTenant({ organizationId, userId: USER }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  async function project(organizationId: string, name: string): Promise<string> {
    return first(
      await inOrg(organizationId, () =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${organizationId}, ${name}, ${USER}, ${`proj_rooms_${name}_${STAMP}`}) returning id`)
      )
    )
  }

  async function document(filename: string, held = false): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${ids.project}::uuid, 'project', ${filename}, gen_random_uuid(),
                  ${`proj_rooms_${ids.project}`}, ${held ? UPLOADER : USER}, ${held ? 'quarantined' : 'completed'},
                  ${held ? 'quarantined' : 'clean'}) returning id`)
      )
    )
  }

  async function version(documentId: string): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into document_versions (organization_id, document_id, project_id, version_number, state, file_id,
                                         content_hash, created_by, approved_by, approved_at)
          values (${ORG}, ${documentId}::uuid, ${ids.project}::uuid, 1, 'published',
                  gen_random_uuid(), ${`sha256:${STAMP}${documentId}`}, ${USER}, ${USER}, now())
          returning id`)
      )
    )
  }

  const of = (documentId = ids.document, versionId = ids.version) => ({ organizationId: ORG, documentId, versionId })
  const member = () => readers.memberReader(USER)
  const READ = { state: 'read' as const, scales: [], modelRead: false, capped: false, reason: null, retryable: false }
  const AWAY = { ...READ, state: 'failed' as const, reason: 'unreachable', retryable: true }
  const shown = async (page: number) =>
    (await repo.listRoomsOfPages(of(), await repo.listRoomPages(of(), member(), page), member())).map((found) => [
      found.room.id,
      found.correction?.id ?? null,
    ])

  const room = (label: string, at: [number, number]): import('./repository').NewRoom => ({
    label,
    name: `Raum ${label}`,
    use: null,
    labelAt: at,
    outline: [
      [at[0] - 0.05, at[1] - 0.05],
      [at[0] + 0.05, at[1] - 0.05],
      [at[0] + 0.05, at[1] + 0.05],
      [at[0] - 0.05, at[1] + 0.05],
    ],
    alternative: [],
    method: 'walls',
    stamp: [label, '12,40 m²'],
    printedArea: '12,40 m²',
    stampsInside: 1,
    measurement: null,
    noNumber: null,
  })

  async function readPage(page: number, labels: string[], calibrations = '', version = of(), reader = member()) {
    const claim = await repo.claimRoomPage(version, { page, calibrations, trigger: 'opened' }, reader)
    expect(claim.claimed).toBe(true)
    const rooms = labels.map((label, index) => room(label, [0.2 + index * 0.2, 0.5]))
    const finished = await repo.finishRoomPage(version, claim.row, READ, rooms)
    if (!finished) throw new Error('the reading was taken over')
    return finished
  }

  const correction = (roomId: string, label: string) => ({
    roomId,
    outline: [
      [0.1, 0.4],
      [0.3, 0.4],
      [0.3, 0.6],
      [0.1, 0.6],
    ] as [number, number][],
    measurement: null,
    noNumber: null,
    premise: { label, labelAt: [0.2, 0.5] as [number, number] },
    createdBy: USER,
  })

  async function refusal(run: () => PromiseLike<unknown>): Promise<string> {
    try {
      await run()
    } catch (error) {
      for (let current: unknown = error; current instanceof Error; current = current.cause) {
        const name = (current as { constraint_name?: unknown }).constraint_name
        if (typeof name === 'string') return name
      }
      return String(error)
    }
    return 'accepted'
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    readers = await import('@/lib/documents/visibility')
    ids.project = await project(ORG, 'Schule')
    await project(OTHER_ORG, 'Fremd')
    ids.document = await document('EG_Grundriss.pdf')
    ids.held = await document('Held_Grundriss.pdf', true)
    ids.version = await version(ids.document)
    ids.heldVersion = await version(ids.held)
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      for (const organizationId of [ORG, OTHER_ORG]) {
        await db.execute(sql`delete from projects where organization_id = ${organizationId}`)
      }
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('reads a page once: the first claim reads, a second one while it reads waits, and the rooms keep their order', async () => {
    const claim = await repo.claimRoomPage(of(), { page: 1, calibrations: '', trigger: 'opened' }, member())
    expect(claim).toMatchObject({ claimed: true, row: { page: 1, state: 'reading', generation: 1, readAt: null } })
    const waiting = await repo.claimRoomPage(of(), { page: 1, calibrations: '', trigger: 'agent' }, member())
    expect(waiting).toMatchObject({ claimed: false, row: { id: claim.row.id, state: 'reading' } })

    const finished = await repo.finishRoomPage(of(), claim.row, READ, [room('1.01', [0.2, 0.5]), room('1.02', [0.4, 0.5])])
    expect(finished?.page).toMatchObject({ state: 'read', generation: 1 })
    expect(finished?.page.readAt).toBeInstanceOf(Date)

    const pages = await repo.listRoomPages(of(), member(), 1)
    const stored = await repo.listRoomsOfPages(of(), pages, member())
    expect(stored.map((found) => [found.room.label, found.room.position, found.room.revision, found.correction])).toEqual([
      ['1.01', 0, 1, null],
      ['1.02', 1, 1, null],
    ])
    expect((await repo.claimRoomPage(of(), { page: 1, calibrations: '', trigger: 'opened' }, member())).claimed).toBe(false)
  })

  it('reads a page again when its scale changed, and lists only the newest reading', async () => {
    await readPage(2, ['2.01'])
    const again = await repo.claimRoomPage(of(), { page: 2, calibrations: 'cal-a', trigger: 'opened' }, member())
    expect(again).toMatchObject({ claimed: true, row: { generation: 2, state: 'reading', calibrations: 'cal-a' } })
    await repo.finishRoomPage(of(), again.row, READ, [room('2.01', [0.2, 0.5]), room('2.02', [0.4, 0.5])])

    const pages = await repo.listRoomPages(of(), member(), 2)
    const stored = await repo.listRoomsOfPages(of(), pages, member())
    expect(stored.map((found) => [found.room.label, found.room.generation])).toEqual([
      ['2.01', 2],
      ['2.02', 2],
    ])
  })

  it('takes over a reading that stopped answering, and the late finish of the old one writes nothing', async () => {
    const stuck = await repo.claimRoomPage(of(), { page: 3, calibrations: '', trigger: 'opened' }, member())
    const later = Date.now() + repo.READING_TAKEN_OVER_MS + 1000
    const taken = await repo.claimRoomPage(of(), { page: 3, calibrations: '', trigger: 'opened' }, member(), later)
    expect(taken).toMatchObject({ claimed: true, row: { id: stuck.row.id, generation: 2 } })

    expect(await repo.finishRoomPage(of(), stuck.row, READ, [room('3.01', [0.2, 0.5])])).toBeNull()
    expect(await repo.finishRoomPage(of(), taken.row, READ, [room('3.02', [0.2, 0.5])])).not.toBeNull()
    const stored = await repo.listRoomsOfPages(of(), await repo.listRoomPages(of(), member(), 3), member())
    expect(stored.map((found) => found.room.label)).toEqual(['3.02'])
  })

  it('reads a failed page again only while the engine was away, each time after a longer wait, and then stops', async () => {
    const claimAt = (at: number) => repo.claimRoomPage(of(), { page: 4, calibrations: '', trigger: 'opened' }, member(), at)
    let at = Date.now()
    let claim = await claimAt(at)
    for (const wait of repo.RETRY_AFTER_MS) {
      const failed = await repo.finishRoomPage(of(), claim.row, AWAY, [], at)
      expect(failed?.page.retryAt?.getTime()).toBe(at + wait)
      expect((await claimAt(at + wait - 1000)).claimed).toBe(false)
      at += wait
      claim = await claimAt(at)
      expect(claim).toMatchObject({ claimed: true, row: { reason: null, retryAt: null } })
    }
    const last = await repo.finishRoomPage(of(), claim.row, AWAY, [], at)
    expect(last?.page).toMatchObject({ attempts: repo.RETRY_AFTER_MS.length + 1, retryAt: null })
    expect((await claimAt(at + 86_400_000)).claimed).toBe(false)
    expect((await repo.claimRoomPage(of(), { page: 4, calibrations: 'cal-a', trigger: 'scale' }, member())).row).toMatchObject({
      state: 'reading',
      attempts: 0,
    })
  })

  it('reads a failed page again at once when a person asks, and starts the waits over when it fails again', async () => {
    const at = Date.now()
    const claimAt = (trigger: 'opened' | 'retry', when = at) =>
      repo.claimRoomPage(of(), { page: 14, calibrations: '', trigger }, member(), when)
    await repo.finishRoomPage(of(), (await claimAt('opened')).row, AWAY, [], at)
    await repo.finishRoomPage(of(), (await claimAt('opened', at + repo.RETRY_AFTER_MS[0])).row, AWAY, [], at)
    expect((await claimAt('opened')).claimed).toBe(false)

    const pressed = await claimAt('retry')
    expect(pressed).toMatchObject({ claimed: true, row: { state: 'reading', trigger: 'retry', attempts: 0, retryAt: null } })
    const away = await repo.finishRoomPage(of(), pressed.row, AWAY, [], at)
    expect(away?.page).toMatchObject({ attempts: 1, retryAt: new Date(at + repo.RETRY_AFTER_MS[0]) })

    const unusable = { ...AWAY, reason: 'no rooms', retryable: false }
    await repo.finishRoomPage(of(), (await claimAt('retry')).row, unusable, [], at)
    expect((await claimAt('opened', at + 86_400_000)).claimed).toBe(false)
    expect((await claimAt('retry')).claimed).toBe(true)
  })

  it('does not read again a page the engine answered with nothing it could use, until its scale changes', async () => {
    const claim = await repo.claimRoomPage(of(), { page: 10, calibrations: '', trigger: 'opened' }, member())
    await repo.finishRoomPage(of(), claim.row, { ...AWAY, reason: 'no rooms', retryable: false }, [])
    const later = Date.now() + 86_400_000
    expect((await repo.claimRoomPage(of(), { page: 10, calibrations: '', trigger: 'opened' }, member(), later)).claimed).toBe(false)
    expect((await repo.claimRoomPage(of(), { page: 10, calibrations: 'cal-a', trigger: 'scale' }, member())).claimed).toBe(true)
  })

  it('keeps showing the last rooms read while a reading again runs or fails, and carries their corrections on', async () => {
    const { rooms } = await readPage(11, ['11.01'])
    const fix = await repo.correctRoom(of(), correction(rooms[0].id, '11.01'), null, member())
    if (fix === 'conflict') throw new Error('the correction conflicted')
    const failing = await repo.claimRoomPage(of(), { page: 11, calibrations: 'cal-a', trigger: 'scale' }, member())
    expect(await shown(11)).toEqual([[rooms[0].id, fix.correction.id]])
    await repo.finishRoomPage(of(), failing.row, AWAY, [])
    expect(await shown(11)).toEqual([[rooms[0].id, fix.correction.id]])

    const again = await readPage(11, ['11.01'], 'cal-b')
    expect(again.page).toMatchObject({ generation: 3, roomsGeneration: 3, roomsCalibrations: 'cal-b', carryFrom: 1 })
    expect((await repo.correctionsToCarry(of(), again.page, member())).map((row) => row.id)).toEqual([fix.correction.id])
  })

  it('refuses a correction of a room a reading again replaced, and undoing one there', async () => {
    const { rooms } = await readPage(12, ['12.01'])
    const fix = await repo.correctRoom(of(), correction(rooms[0].id, '12.01'), null, member())
    if (fix === 'conflict') throw new Error('the correction conflicted')
    await readPage(12, ['12.01'], 'cal-a')
    expect(await repo.correctRoom(of(), correction(rooms[0].id, '12.01'), null, member())).toBe('conflict')
    expect(await repo.correctRoom(of(), correction(rooms[0].id, '12.01'), 2, member())).toBe('conflict')
    expect(
      await repo.revertRoomCorrection(
        of(),
        { roomId: rooms[0].id, correctionId: fix.correction.id, expectedRevision: null, revertedBy: USER },
        member()
      )
    ).toBe('conflict')
  })

  it('keeps a correction apart from the reading, refuses a stale revision, and undoes only the newest one', async () => {
    const { rooms } = await readPage(5, ['5.01'])
    const [read] = rooms
    const firstFix = await repo.correctRoom(of(), correction(read.id, '5.01'), 1, member())
    if (firstFix === 'conflict') throw new Error('the first correction conflicted')
    expect(firstFix.room.revision).toBe(2)
    expect(await repo.correctRoom(of(), correction(read.id, '5.01'), 1, member())).toBe('conflict')
    const secondFix = await repo.correctRoom(of(), correction(read.id, '5.01'), 2, member())
    if (secondFix === 'conflict') throw new Error('the second correction conflicted')

    const found = await repo.findStoredRoom(of(), read.id, member())
    expect(found).toMatchObject({ room: { revision: 3, outline: read.outline }, correction: { id: secondFix.correction.id } })

    const revert = (correctionId: string, expectedRevision: number | null) =>
      repo.revertRoomCorrection(of(), { roomId: read.id, correctionId, expectedRevision, revertedBy: UPLOADER }, member())
    expect(await revert(firstFix.correction.id, null)).toBe('not-latest')
    expect(await revert(secondFix.correction.id, 2)).toBe('conflict')
    expect(await revert(secondFix.correction.id, 3)).toMatchObject({ revision: 4 })
    expect(await revert(secondFix.correction.id, null)).toBe('not-latest')

    const after = await repo.findStoredRoom(of(), read.id, member())
    expect(after?.correction?.id).toBe(firstFix.correction.id)
    const reverted = await inOrg(ORG, () =>
      db.execute<{ reverted_by: string | null }>(
        sql`select reverted_by from document_room_corrections where id = ${secondFix.correction.id}::uuid`
      )
    )
    expect(Array.from(reverted)[0]?.reverted_by).toBe(UPLOADER)
  })

  it('hands the corrections of the reading before to a reading again, and only those not undone', async () => {
    const { rooms } = await readPage(6, ['6.01', '6.02'])
    const kept = await repo.correctRoom(of(), correction(rooms[0].id, '6.01'), null, member())
    const undone = await repo.correctRoom(of(), correction(rooms[1].id, '6.02'), null, member())
    if (kept === 'conflict' || undone === 'conflict') throw new Error('a correction conflicted')
    await repo.revertRoomCorrection(
      of(),
      { roomId: rooms[1].id, correctionId: undone.correction.id, expectedRevision: null, revertedBy: USER },
      member()
    )

    const again = await readPage(6, ['6.01', '6.02'], 'cal-b')
    expect(again.page.carryFrom).toBe(1)
    const carried = await repo.correctionsToCarry(of(), again.page, member())
    expect(carried.map((row) => row.id)).toEqual([kept.correction.id])

    const carry = () =>
      repo.correctRoom(of(), { ...correction(again.rooms[0].id, '6.01'), carriedFrom: kept.correction.id }, null, member())
    expect(await carry()).toMatchObject({ correction: { carriedFrom: kept.correction.id, carryOutcome: 'applied' } })
    expect(await carry()).toBe('conflict')
    expect(await repo.correctionsToCarry(of(), again.page, member())).toEqual([])

    await repo.finishCarry(of(), again.page)
    const [after] = await repo.listRoomPages(of(), member(), 6)
    expect(after.carryFrom).toBeNull()
  })

  it('lists the rooms of every read page of a version, newest reading only, with their corrections, for the totals', async () => {
    const documentId = await document('OG_Grundriss.pdf')
    const plan = of(documentId, await version(documentId))
    const first = await readPage(1, ['1.01', '1.02'], '', plan)
    const fix = await repo.correctRoom(plan, correction(first.rooms[1].id, '1.02'), null, member())
    if (fix === 'conflict') throw new Error('the correction conflicted')
    await readPage(2, ['2.01'], '', plan)
    const again = await readPage(2, ['2.01', '2.02'], 'cal-a', plan)
    await readPage(3, ['3.01'], '', plan)
    const failing = await repo.claimRoomPage(plan, { page: 3, calibrations: 'cal-a', trigger: 'scale' }, member())
    await repo.finishRoomPage(plan, failing.row, AWAY, [])

    const listed = await repo.listReadRoomsOfVersion(plan, member())
    expect(listed.map((found) => [found.room.id, found.correction?.id ?? null])).toEqual([
      [first.rooms[0].id, null],
      [first.rooms[1].id, fix.correction.id],
      [again.rooms[0].id, null],
      [again.rooms[1].id, null],
    ])

    const heldId = await document('Held_OG_Grundriss.pdf', true)
    const held = of(heldId, await version(heldId))
    const { rooms } = await readPage(1, ['H.01'], '', held, readers.memberReader(UPLOADER))
    expect(await repo.listReadRoomsOfVersion(held, member())).toEqual([])
    expect((await repo.listReadRoomsOfVersion(held, readers.memberReader(UPLOADER))).map((found) => found.room.id)).toEqual([
      rooms[0].id,
    ])
  })

  it('shows a held document’s rooms only to those the document is not held from', async () => {
    const held = of(ids.held, ids.heldVersion)
    await readPage(1, ['H.01'], '', held, readers.memberReader(UPLOADER))
    expect(await repo.listRoomPages(held, member())).toEqual([])
    expect(await repo.listRoomPages(held, readers.SCREENED_ONLY)).toEqual([])
    expect(await repo.listRoomPages(held, readers.memberReader(UPLOADER))).toHaveLength(1)
    expect(await repo.listRoomPages(held, readers.REVIEWER_READER)).toHaveLength(1)
  })

  it('keeps another organization out: it reads none and cannot plant one', async () => {
    await readPage(7, ['7.01'])
    const seen = await inOrg(OTHER_ORG, () =>
      db.execute<{ count: string }>(sql`select count(*)::text as count from document_rooms`)
    )
    expect(Array.from(seen)[0]?.count).toBe('0')
    expect(
      await refusal(() =>
        inOrg(OTHER_ORG, () =>
          db.execute(sql`
            insert into document_room_pages (organization_id, document_id, version_id, page, state, trigger)
            values (${OTHER_ORG}, ${ids.document}::uuid, ${ids.version}::uuid, 8, 'reading', 'opened')`)
        )
      )
    ).toBe('document_room_pages_document_fk')
  })

  it('names the version and the storey of each page the page map read, for the room list', async () => {
    await inOrg(ORG, () =>
      db.execute(sql`
        insert into document_page_map (organization_id, document_id, page, storey, model)
        values (${ORG}, ${ids.document}::uuid, 2, 'ground', 'test'), (${ORG}, ${ids.document}::uuid, 3, null, 'test')`)
    )
    expect(await repo.roomListFacts(of(), member())).toEqual({ version: 1, storeys: new Map([[2, 'ground']]) })
    expect(await repo.roomListFacts(of(ids.held, ids.heldVersion), member())).toEqual({ version: null, storeys: new Map() })
  })

  it('refuses a read page that waits for a retry', async () => {
    expect(
      await refusal(() =>
        inOrg(ORG, () =>
          db.execute(sql`
            insert into document_room_pages (organization_id, document_id, version_id, page, state, trigger, read_at, retry_at)
            values (${ORG}, ${ids.document}::uuid, ${ids.version}::uuid, 13, 'read', 'opened', now(), now())`)
        )
      )
    ).toBe('document_room_pages_retry_failed')
  })

  it('refuses a page whose state and reading time disagree', async () => {
    expect(
      await refusal(() =>
        inOrg(ORG, () =>
          db.execute(sql`
            insert into document_room_pages (organization_id, document_id, version_id, page, state, trigger)
            values (${ORG}, ${ids.document}::uuid, ${ids.version}::uuid, 9, 'read', 'opened')`)
        )
      )
    ).toBe('document_room_pages_read_stamped')
  })
})
