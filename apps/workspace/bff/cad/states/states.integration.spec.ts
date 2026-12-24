/**
 * @vitest-environment node
 *
 * The state of an open model reaching its project, against a REAL Postgres through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/cad/states/states.integration.spec.ts
 *
 * The machine is played by calling the connector's own service, as its routes do. Files are kept in memory.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { CadDevice } from '@/lib/db/schema/cad'
import { GROUND, ROOM, WALL, WINDOW, box, frame, piece } from './state.fixtures'
import type { CadPiece, CadStateOccasion } from './piece'
import { hashOf, stateHash } from './state-hash'
import type { CadStateAnswer } from './state-wire'

const requireProjectAccess = vi.fn(async (_session: unknown, _projectId: string, _permission: string) => ({ role: 'project-editor' }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: async (_org: string, ids: string[]) => new Map(ids.map((id) => [id, { name: id }])) }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolveMemberSession: async ({ userId, organizationId }: { userId: string; organizationId: string }) => sessionOf(userId, organizationId) }))
const modelSharingOn = vi.fn(async () => true)
vi.mock('@/lib/organizations/model-sharing', () => ({ modelSharingOn }))
const forgetBlobs = vi.fn(async (_organizationId: string, _ids: readonly string[]): Promise<string[]> => [])
vi.mock('@/lib/files/blobs', () => ({ forgetBlobs, readBlob: vi.fn(async () => null) }))
vi.mock('../live', async (importOriginal) => ({ ...(await importOriginal<object>()), tellPerson: vi.fn(async () => undefined) }))

const getAccessibleDocument = vi.fn(async (_session: unknown, _id: string) => ({}))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument }))
const uploadDocument = vi.fn()
const deleteDocument = vi.fn(async (_session: unknown, _id: string, _request?: Request): Promise<void> => undefined)
vi.mock('@/lib/documents/document-edits', () => ({ deleteDocument }))
const assertNoActiveHold = vi.fn(async () => undefined)
vi.mock('@/lib/compliance/holds', () => ({ assertNoActiveHold }))
const projectsHolding = vi.fn(async (_session: unknown, projects: readonly { id: string; name: string }[], _permissions?: readonly string[]) => [...projects])
vi.mock('@/lib/projects/service', async (importOriginal) => ({ ...(await importOriginal<object>()), projectsHolding }))
vi.mock('@/lib/documents/shelf-upload', () => ({ uploadDocument }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_states_${Date.now()}`
const sessionOf = (userId: string, organizationId = ORG) =>
  ({ userId, organizationId, featureFlags: ['cad-connector'], permissions: [] }) as Partial<AuthorizedSession> as AuthorizedSession
const ANNA = sessionOf('user_states_anna')
const BEN = sessionOf('user_states_ben')

const wall = piece(WALL, { type: 'Wall', ifcType: 'IfcWall', story: 0, bodies: [box([0, 0, 0], [5, 0.3, 3])] })
const room = piece(ROOM, { type: 'Zone', story: 0, bodies: [box([0, 0, 0], [4, 4, 3])] })
const window = piece(WINDOW, { type: 'Window', ifcType: 'IfcWindow', story: 0, host: WALL, bodies: [box([1, 0, 1], [2, 0.3, 2])] })
const STANDS_ON = JSON.stringify(frame({ storeys: [GROUND] }))

describe.skipIf(!url)('the state of an open model in its project, against Postgres', () => {
  let states: typeof import('./state-service')
  let views: typeof import('./state-views')
  let repository: typeof import('./state-repository')
  let links: typeof import('./model-link')
  let sweep: typeof import('./state-sweep')
  let copies: typeof import('./model-copies')
  let lastFiled = ''
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let projectId = ''
  let key = ''

  const execute = async <T>(query: ReturnType<typeof sql>, organizationId = ORG): Promise<T[]> =>
    (await withTenant({ organizationId, userId: ANNA.userId }, () => db.execute(query))) as unknown as T[]
  const count = async (table: 'cad_pieces' | 'cad_states' | 'document_versions'): Promise<number> =>
    (await execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE project_id = ${projectId}`))[0].n
  const versions = () => execute<{ change_note: string | null; state: string }>(sql`SELECT change_note, state FROM document_versions WHERE project_id = ${projectId} ORDER BY version_number`)

  const link = (session: AuthorizedSession, projectKey: string, over: { kind?: 'solo' | 'teamwork'; sameAs?: string; name?: string } = {}) =>
    links.linkToModel({ organizationId: session.organizationId, userId: session.userId }, { projectKey, projectName: over.name ?? 'Haus.pln', projectKind: over.kind ?? 'solo' }, projectId, { sameModelAs: over.sameAs, shares: true })

  async function machineOf({ userId, organizationId }: AuthorizedSession): Promise<CadDevice> {
    const id = randomUUID()
    const [selector, hash] = [id.replaceAll('-', '').slice(0, 22), hashOf(id)]
    await withTenant({ organizationId, userId }, () =>
      db.execute(sql`INSERT INTO cad_devices (id, organization_id, user_id, name, credential, credential_selector, credential_hash, connected_at) VALUES (${id}, ${organizationId}, ${userId}, 'PC', 'token', ${selector}, ${hash}, now())`)
    )
    return { id, organizationId, userId } as CadDevice
  }

  /** Sends as the connector does: asks what is missing, sends only that, then the list. */
  async function send(session: AuthorizedSession, projectKey: string, pieces: CadPiece[], occasion: CadStateOccasion = 'calm', message: string | null = null) {
    const machine = await machineOf(session)
    const texts = new Map(pieces.map((one) => [hashOf(JSON.stringify(one)), JSON.stringify(one)]))
    const { missing } = await states.piecesWanted(machine, projectKey, [...texts.keys()])
    if (missing.length > 0) await states.acceptPieces(machine, projectKey, missing.map((hash) => texts.get(hash) as string))
    const elements = Object.fromEntries(pieces.map((one) => [one.guid, hashOf(JSON.stringify(one))]))
    const answer = await states.acceptState(machine, { projectKey, frame: STANDS_ON, elements, occasion, message }, new Request('https://office.test'))
    return { answer, sent: missing.length }
  }

  /** What uploadDocument leaves behind, without its storage. */
  async function filed(_session: AuthorizedSession, input: { projectId: string; file: File; automatic?: { changeNote: string | null }; onConflict: unknown; uploadBatchId?: string | null }) {
    const replaces = typeof input.onConflict === 'object' && input.onConflict !== null ? (input.onConflict as { replaces: string }).replaces : null
    const documentId = replaces ?? randomUUID()
    const batch = input.uploadBatchId ?? null
    if (!replaces) {
      await execute(sql`INSERT INTO documents (id, organization_id, project_id, scope, filename, collection_name, created_by, status, file_id, upload_batch_id)
        VALUES (${documentId}, ${ORG}, ${input.projectId}, 'project', ${`${documentId}.ifc`}, 'c', ${ANNA.userId}, 'uploaded', ${randomUUID()}, ${batch})`)
    } else {
      await execute(sql`UPDATE documents SET upload_batch_id = ${batch} WHERE id = ${documentId}`)
    }
    await execute(sql`UPDATE document_versions SET state = 'superseded' WHERE document_id = ${documentId}`)
    const [version] = await execute<{ id: string }>(sql`INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, origin, file_id, created_by, change_note)
      SELECT ${ORG}, ${documentId}, ${input.projectId}, coalesce(max(version_number), 0) + 1, 'published', 'upload', ${randomUUID()}, ${ANNA.userId}, ${input.automatic?.changeNote ?? null}
      FROM document_versions WHERE document_id = ${documentId} RETURNING id`)
    await execute(sql`UPDATE documents SET published_version_id = ${version.id} WHERE id = ${documentId}`)
    lastFiled = documentId
    return { documentId, versionId: version.id, filename: input.file.name, status: 'uploaded' }
  }
  const ifcAt = async (call: number): Promise<string> => (uploadDocument.mock.calls[call][1] as { file: File }).file.text()

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    states = await import('./state-service')
    views = await import('./state-views')
    repository = await import('./state-repository')
    links = await import('./model-link')
    sweep = await import('./state-sweep')
    copies = await import('./model-copies')
  })
  beforeEach(async () => {
    uploadDocument.mockReset().mockImplementation(filed)
    forgetBlobs.mockReset().mockResolvedValue([])
    deleteDocument.mockReset()
    projectsHolding.mockReset().mockImplementation(async (_session, projects) => [...projects])
    modelSharingOn.mockResolvedValue(true)
    getAccessibleDocument.mockReset().mockResolvedValue({})
    requireProjectAccess.mockReset().mockResolvedValue({ role: 'project-editor' })
    const [project] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Lindengasse', ${ANNA.userId}, ${`c_${randomUUID()}`}) RETURNING id`
    )
    projectId = project.id
    key = hashOf(projectId)
    await link(ANNA, key)
  })
  afterAll(() => vi.unstubAllEnvs())

  it('files the first copy, then only what a change made different', async () => {
    const first = await send(ANNA, key, [wall, room], 'opened')
    expect(first).toMatchObject({ sent: 2, answer: { status: 'kept', contentHash: stateHash(STANDS_ON, { [WALL]: hashOf(JSON.stringify(wall)), [ROOM]: hashOf(JSON.stringify(room)) }) } })
    expect(await ifcAt(0)).toContain('IFCWALL(')

    const second = await send(ANNA, key, [wall, room, window], 'change', 'Fenster in der Südwand')
    expect(second).toMatchObject({ sent: 1, answer: { status: 'kept' } })
    expect(await ifcAt(1)).toContain('IFCWINDOW(')
    expect(await versions()).toEqual([{ change_note: null, state: 'superseded' }, { change_note: 'Fenster in der Südwand', state: 'published' }])
  })

  it('is the upload of the person whose Archicad sent it: each version comes in a sealed batch of theirs that tells nobody', async () => {
    await send(ANNA, key, [wall, room], 'opened')
    await send(ANNA, key, [wall, room, window], 'change')
    const batches = await execute<{ created_by: string; sealed: boolean; expected_count: number; announces_completion: boolean; starts_intake: boolean; holds: string | null }>(
      sql`SELECT b.created_by, b.sealed_at IS NOT NULL AS sealed, b.expected_count, b.announces_completion, b.starts_intake,
            (SELECT d.id::text FROM documents d WHERE d.upload_batch_id = b.id) AS holds
          FROM upload_batches b WHERE b.project_id = ${projectId} ORDER BY b.created_at`
    )
    expect(batches).toEqual([
      { created_by: ANNA.userId, sealed: true, expected_count: 1, announces_completion: false, starts_intake: false, holds: null },
      { created_by: ANNA.userId, sealed: true, expected_count: 1, announces_completion: false, starts_intake: false, holds: lastFiled },
    ])
  })

  it('makes no version when nothing changed, and one when a change is taken back', async () => {
    await send(ANNA, key, [wall, room])
    expect((await send(ANNA, key, [wall, room], 'closing')).answer.status).toBe('unchanged')
    await send(ANNA, key, [wall])
    expect(await send(ANNA, key, [wall, room])).toMatchObject({ sent: 0, answer: { status: 'kept' } })
    expect(await count('document_versions')).toBe(3)
  })

  it('names what is missing after a connection broke in the middle, and files nothing until it is there', async () => {
    const machine = await machineOf(ANNA)
    const elements = { [WALL]: hashOf(JSON.stringify(wall)), [ROOM]: hashOf(JSON.stringify(room)) }
    await states.acceptPieces(machine, key, [JSON.stringify(wall)])
    const early: CadStateAnswer = await states.acceptState(machine, { projectKey: key, frame: STANDS_ON, elements, occasion: 'calm', message: null }, new Request('https://office.test'))
    expect(early).toEqual({ status: 'missing', missing: [elements[ROOM]] })
    expect(uploadDocument).not.toHaveBeenCalled()
    expect((await send(ANNA, key, [wall, room])).sent).toBe(1)
  })

  it('leaves no state behind when its version could not be filed, so the next try is no repetition', async () => {
    uploadDocument.mockRejectedValueOnce(new Error('storage away'))
    await expect(send(ANNA, key, [wall])).rejects.toThrow('storage away')
    expect(await count('cad_states')).toBe(0)
    expect(await execute(sql`SELECT 1 FROM upload_batches WHERE project_id = ${projectId}`)).toHaveLength(0)
    expect((await send(ANNA, key, [wall])).answer.status).toBe('kept')
  })

  it('refuses what is no element', async () => {
    await expect(states.acceptPieces(await machineOf(ANNA), key, ['{"format":1}'])).rejects.toMatchObject({ status: 400 })
    expect(await count('cad_pieces')).toBe(0)
  })

  it('keeps two people on one model in one file, and does not let an old copy push the newest aside by being opened', async () => {
    const [shared] = await views.listSharedModels(ANNA, projectId)
    const bensKey = hashOf('ben')
    await link(BEN, bensKey, { sameAs: shared.id })
    await send(ANNA, key, [wall])
    await send(ANNA, key, [wall, room])
    expect((await send(BEN, bensKey, [wall], 'opened')).answer.status).toBe('older')
    expect((await send(BEN, bensKey, [wall, window])).answer.status).toBe('kept')
    expect(await execute(sql`SELECT DISTINCT document_id FROM document_versions WHERE project_id = ${projectId}`)).toHaveLength(1)
    const [model] = await views.listSharedModels(ANNA, projectId)
    expect(model).toMatchObject({ standing: { copying: { kind: 'on' }, newest: { by: BEN.userId } }, current: null })
  })

  it('knows a shared model by its address, and never takes two files of one name for the same model', async () => {
    const teamwork = hashOf('server/Haus')
    expect(await link(ANNA, teamwork, { kind: 'teamwork' })).toBe(await link(BEN, teamwork, { kind: 'teamwork' }))
    const one = await link(ANNA, hashOf('C:/a/Haus.pln'))
    expect(await link(BEN, hashOf('C:/a/Haus.pln'))).not.toBe(one)
    await expect(link(BEN, hashOf('x'), { sameAs: randomUUID() })).rejects.toMatchObject({ status: 404 })
  })

  it('stays silent while paused, after the office switched it off, and without the right to file', async () => {
    const [{ id }] = await views.listSharedModels(ANNA, projectId)
    expect(await views.pauseSharing(ANNA, projectId, id, true)).toMatchObject([{ standing: { copying: { kind: 'paused', since: expect.any(String), by: ANNA.userId } } }])
    await expect(send(ANNA, key, [wall])).rejects.toMatchObject({ status: 409, details: { reason: 'sharing-paused' } })
    await views.pauseSharing(ANNA, projectId, id, false)

    modelSharingOn.mockResolvedValue(false)
    await expect(send(ANNA, key, [wall])).rejects.toMatchObject({ status: 403, details: { reason: 'sharing-off' } })
    expect(await views.listSharedModels(ANNA, projectId)).toMatchObject([{ standing: { copying: { kind: 'office-off' } } }])
    modelSharingOn.mockResolvedValue(true)

    requireProjectAccess.mockImplementation(async (_session, _projectId, permission) => {
      if (permission === 'project:documents:write') throw new ForbiddenError('no')
      return { role: 'project-viewer' }
    })
    await expect(send(ANNA, key, [wall])).rejects.toMatchObject({ status: 403 })
    expect(await count('cad_pieces')).toBe(0)
  })

  it('takes nothing for a model nobody linked, and shows nothing to another office', async () => {
    await expect(states.piecesWanted(await machineOf(ANNA), hashOf('unknown'), [hashOf('a')])).rejects.toMatchObject({ status: 404 })
    await expect(states.piecesWanted(await machineOf(BEN), key, [hashOf('a')])).rejects.toMatchObject({ status: 404 })
    await send(ANNA, key, [wall])
    for (const table of ['cad_models', 'cad_pieces', 'cad_states']) expect(await execute(sql`SELECT 1 FROM ${sql.identifier(table)}`, 'org_other')).toHaveLength(0)
  })

  it('shares nothing of a model linked before anybody asked, until its person agrees', async () => {
    await execute(sql`UPDATE cad_project_links SET model_id = NULL, shares = NULL WHERE project_key = ${key}`)
    await expect(send(ANNA, key, [wall])).rejects.toMatchObject({ status: 404 })
    const owner = { organizationId: ORG, userId: ANNA.userId }
    const opened = { projectKey: key, projectName: 'Haus.pln', projectKind: 'solo' as const }
    await links.linkToModel(owner, opened, projectId)
    await expect(send(ANNA, key, [wall])).rejects.toMatchObject({ status: 404 })
    await links.linkToModel(owner, opened, projectId, { shares: false })
    await links.linkToModel(owner, opened, projectId)
    await expect(send(ANNA, key, [wall])).rejects.toMatchObject({ status: 404 })
    await links.linkToModel(owner, opened, projectId, { shares: true })
    expect((await send(ANNA, key, [wall])).answer.status).toBe('kept')
  })

  it('shows a model only to those who may open its file', async () => {
    await send(ANNA, key, [wall])
    const [{ id }] = await views.listSharedModels(ANNA, projectId)
    getAccessibleDocument.mockRejectedValue(new NotFoundError())
    expect(await views.listSharedModels(BEN, projectId)).toEqual([])
    await expect(views.listModelStates(BEN, projectId, id)).rejects.toMatchObject({ status: 404 })
  })

  it('stops, instead of filing it again, once somebody deleted the file', async () => {
    await send(ANNA, key, [wall])
    await execute(sql`DELETE FROM documents WHERE project_id = ${projectId}`)
    await expect(send(ANNA, key, [wall, room])).rejects.toMatchObject({ details: { reason: 'sharing-paused' } })
    expect(await views.listSharedModels(ANNA, projectId)).toMatchObject([{ standing: { copying: { kind: 'paused' } } }])
  })

  it('goes to the same document after it was renamed and moved, and keeps two models of one name apart', async () => {
    await send(ANNA, key, [wall])
    const [{ documentId }] = await views.listSharedModels(ANNA, projectId)
    const [folder] = await execute<{ id: string }>(sql`INSERT INTO project_folders (organization_id, project_id, name, path) VALUES (${ORG}, ${projectId}, 'Modelle', '/Modelle') RETURNING id`)
    await execute(sql`UPDATE documents SET filename = 'Einreichung.ifc', folder_id = ${folder.id} WHERE id = ${documentId}`)
    await send(ANNA, key, [wall, room])
    expect(uploadDocument.mock.calls[1][1]).toMatchObject({ folderId: folder.id, onConflict: { replaces: documentId } })

    const other = hashOf('C:/other/Haus.pln')
    await link(ANNA, other)
    await send(ANNA, other, [wall])
    const listed = await withTenant(ANNA, () => views.listSharedModels(ANNA, projectId))
    expect(new Set(listed.map((model) => model.documentId)).size).toBe(2)
  })

  it('takes a large model once, and one element of it after that', async () => {
    const many = Array.from({ length: 2000 }, (_, at) => piece(`${at.toString(16).padStart(8, '0').toUpperCase()}-1111-4111-8111-111111111111`, { type: 'Wall', ifcType: 'IfcWall', story: 0, bodies: [box([at, 0, 0], [at + 1, 0.3, 3])] }))
    expect(await send(ANNA, key, many, 'opened')).toMatchObject({ sent: 2000, answer: { status: 'kept' } })
    expect(await send(ANNA, key, [{ ...many[0], bodies: [box([0, 1, 0], [1, 1.3, 3])] }, ...many.slice(1)])).toMatchObject({ sent: 1, answer: { status: 'kept' } })
    expect((await ifcAt(1)).match(/IFCWALL\(/g)).toHaveLength(2000)
  })

  it('compares two states by their lists, and reads only what differs', async () => {
    await send(ANNA, key, [wall, room])
    const moved = { ...wall, bodies: [box([0, 1, 0], [5, 1.3, 3])] }
    await send(ANNA, key, [moved, room, window])
    const [{ id, documentId }] = await views.listSharedModels(ANNA, projectId)
    const [, base] = await views.listModelStates(ANNA, projectId, id)
    const comparison = await views.compareWithState(ANNA, documentId as string, base.id)
    expect(comparison).toMatchObject({ counts: { added: 1, removed: 0, changed: 1 }, unchangedCount: 1, totals: { base: 2, revision: 3 } })
    expect(comparison.changed[0].changes).toEqual([{ field: 'shape', before: null, after: null, delta: null }])
  })

  it('thins out old states, keeps a marked one, and forgets the elements nobody names', async () => {
    for (const pieces of [[wall], [wall, room], [wall, window], [wall, room, window]]) await send(ANNA, key, pieces)
    await execute(sql`UPDATE cad_states SET created_at = '2026-01-05T08:00:00Z'::timestamptz + (interval '1 hour' * (SELECT version_number FROM document_versions v WHERE v.id = version_id)) WHERE project_id = ${projectId}`)
    const [marked] = await execute<{ id: string; document_id: string }>(sql`SELECT id, document_id FROM document_versions WHERE project_id = ${projectId} AND version_number = 1`)
    await execute(sql`UPDATE document_versions SET restored_from_version_id = ${marked.id} WHERE project_id = ${projectId} AND version_number = 4`)
    await execute(sql`UPDATE cad_pieces SET asked_at = '2026-01-05T08:00:00Z' WHERE project_id = ${projectId}`)
    await sweep.sweepCadStates(new Date('2026-12-22T12:00:00Z'))
    expect((await execute<{ version_number: number }>(sql`SELECT version_number FROM document_versions WHERE project_id = ${projectId} ORDER BY 1`)).map((row) => row.version_number)).toEqual([1, 3, 4])
    expect(await count('cad_pieces')).toBe(3)

    await execute(sql`DELETE FROM cad_states WHERE project_id = ${projectId}`)
    await sweep.sweepCadStates(new Date('2026-12-22T12:00:00Z'))
    expect(await count('cad_pieces')).toBe(0)
  })

  it('files nothing from a computer that was ended while its state was on the way', async () => {
    await send(ANNA, key, [wall])
    const machine = await machineOf(ANNA)
    await states.acceptPieces(machine, key, [JSON.stringify(room)])
    await execute(sql`DELETE FROM cad_devices WHERE id = ${machine.id}`)
    const elements = { [ROOM]: hashOf(JSON.stringify(room)) }
    await expect(states.acceptState(machine, { projectKey: key, frame: STANDS_ON, elements, occasion: 'calm', message: null }, new Request('https://office.test'))).rejects.toMatchObject({ status: 401 })
    expect(uploadDocument).toHaveBeenCalledTimes(1)
    expect(await count('cad_states')).toBe(1)
  })

  it('lists for the office what lies where, and counts what the reader may not see', async () => {
    await send(ANNA, key, [wall])
    await send(ANNA, key, [wall, room])
    const listed = () => withTenant(ANNA, () => copies.listOfficeModels(ANNA))
    const mine = async () => (await listed()).models.filter((model) => model.project.id === projectId)
    expect(await mine()).toMatchObject([{ name: 'Haus.pln', project: { name: 'Lindengasse' }, standing: { copying: { kind: 'on' }, newest: { by: ANNA.userId } }, copies: 2, mayDelete: true }])
    const [{ id, firstCopyAt }] = await mine()
    expect(Date.parse(firstCopyAt ?? '')).not.toBeNaN()
    for (const paused of [true, false]) await views.pauseSharing(ANNA, projectId, id, paused)
    expect(await mine()).toMatchObject([{ firstCopyAt }])
    projectsHolding.mockImplementation(async (_session, _projects, permissions) => (permissions ? [] : [{ id: projectId, name: 'Lindengasse' }]))
    expect(await mine()).toMatchObject([{ mayDelete: false }])
    projectsHolding.mockResolvedValue([])
    const nothing = await listed()
    expect(nothing.models).toEqual([])
    expect(nothing.hidden).toBeGreaterThan(0)
  })

  it('says nothing new comes to a project once the file is linked to another, and lets the new one take the versions', async () => {
    await send(ANNA, key, [wall])
    const first = projectId
    const [second] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Hofgasse', ${ANNA.userId}, ${`c_${randomUUID()}`}) RETURNING id`
    )
    projectId = second.id
    await link(ANNA, key)
    await send(ANNA, key, [wall, room])
    const copying = async () =>
      Object.fromEntries(
        (await withTenant(ANNA, () => copies.listOfficeModels(ANNA))).models
          .filter(({ project }) => project.id === first || project.id === second.id)
          .map(({ project, standing, copies: count }) => [project.id, { kind: standing.copying.kind, count }])
      )
    expect(await copying()).toEqual({ [first]: { kind: 'not-sent', count: 1 }, [second.id]: { kind: 'on', count: 1 } })
    const [left] = await execute<{ id: string }>(sql`SELECT id FROM cad_models WHERE project_id = ${first}`)
    expect(await execute(sql`SELECT * FROM cad_models_sent(array[${left.id}]::uuid[])`, `${ORG}_elsewhere`)).toEqual([])
    projectId = first
    await link(BEN, hashOf('bens-copy'), { sameAs: left.id })
    expect((await copying())[first]).toEqual({ kind: 'on', count: 1 })
    modelSharingOn.mockResolvedValue(false)
    expect((await copying())[first]).toEqual({ kind: 'office-off', count: 1 })
  })

  it('says since when a model is copied: from the last time that was switched on, for it or for the office', async () => {
    await send(ANNA, key, [wall])
    const [{ id }] = await views.listSharedModels(ANNA, projectId)
    const since = async () => new Date((await execute<{ since: string }>(sql`SELECT copying_since AS since FROM cad_models WHERE id = ${id}`))[0].since)
    await execute(sql`UPDATE cad_models SET copying_since = '2026-01-01T00:00:00Z' WHERE id = ${id}`)
    await views.pauseSharing(ANNA, projectId, id, true)
    await repository.restartUnpausedCopying(ANNA.organizationId, new Date('2026-02-01'))
    expect(await since()).toEqual(new Date('2026-01-01'))
    await views.pauseSharing(ANNA, projectId, id, false)
    expect((await since()).getTime()).toBeGreaterThan(Date.now() - 60_000)
    await repository.restartUnpausedCopying(ANNA.organizationId, new Date('2026-03-01'))
    expect(await since()).toEqual(new Date('2026-03-01'))
  })

  it('deletes the copies of one model for good, stops it, and leaves the other model of the project whole', async () => {
    const other = hashOf('C:/other/Haus.pln')
    await link(ANNA, other)
    await send(ANNA, other, [wall, window])
    await send(ANNA, key, [wall, room])
    const [first] = (await views.listSharedModels(ANNA, projectId)).filter(({ standing, documentId }) => standing.newest && documentId === lastFiled)
    deleteDocument.mockImplementation(async (_session, id) => void (await execute(sql`DELETE FROM documents WHERE id = ${id}`)))
    await copies.deleteModelCopies(ANNA, projectId, first.id)
    expect(deleteDocument).toHaveBeenCalledWith(ANNA, first.documentId, undefined)
    expect(await count('cad_states')).toBe(1)
    expect(await count('cad_pieces')).toBe(2)
    await expect(send(ANNA, key, [wall])).rejects.toMatchObject({ details: { reason: 'sharing-paused' } })
    expect(await send(ANNA, other, [wall])).toMatchObject({ answer: { status: 'kept' } })

    await views.pauseSharing(ANNA, projectId, first.id, false)
    expect(await send(ANNA, key, [wall, room])).toMatchObject({ answer: { status: 'kept' } })
    expect(lastFiled).not.toBe(first.documentId)
  })

  it('deletes nothing and stops nothing where a legal hold keeps the file, or for somebody who may only read', async () => {
    await send(ANNA, key, [wall])
    const [{ id }] = await views.listSharedModels(ANNA, projectId)
    assertNoActiveHold.mockRejectedValueOnce(new ConflictError('held', { reason: 'legal-hold' }))
    await expect(copies.deleteModelCopies(ANNA, projectId, id)).rejects.toMatchObject({ status: 409 })
    requireProjectAccess.mockRejectedValueOnce(new ForbiddenError())
    await expect(copies.deleteModelCopies(BEN, projectId, id)).rejects.toMatchObject({ status: 403 })
    await expect(copies.deleteModelCopies(ANNA, projectId, randomUUID())).rejects.toMatchObject({ status: 404 })
    expect(await views.listSharedModels(ANNA, projectId)).toMatchObject([{ standing: { copying: { kind: 'on' } } }])
    expect(await count('cad_states')).toBe(1)
    expect(deleteDocument).not.toHaveBeenCalled()
  })

  it('starts a new file when sharing goes on after somebody deleted the old one', async () => {
    await send(ANNA, key, [wall])
    const [{ id, documentId }] = await views.listSharedModels(ANNA, projectId)
    await execute(sql`DELETE FROM documents WHERE id = ${documentId}`)
    await expect(send(ANNA, key, [wall, room])).rejects.toMatchObject({ details: { reason: 'sharing-paused' } })
    await views.pauseSharing(ANNA, projectId, id, false)
    expect(await send(ANNA, key, [wall, room])).toMatchObject({ answer: { status: 'kept' } })
  })

  it('has decided for every table that points at a version whether it ties the version down', async () => {
    const pointing = await execute<{ entry: string }>(sql`
      SELECT c.conrelid::regclass::text || '.' || a.attname AS entry FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) AND a.attname LIKE '%version_id'
      WHERE c.contype = 'f' AND c.confrelid = 'document_versions'::regclass`)
    const tied = sweep.TIED_TO_A_VERSION.map(([table, column]) => `${table}.${column}`)
    const goesWithIt = pointing.map(({ entry }) => entry).filter((entry) => !(tied as string[]).includes(entry))
    expect(goesWithIt.sort()).toEqual([
      'document_room_pages.version_id',
      'document_rooms.version_id',
      'drawing_symbol_groups.version_id',
      'drawing_symbol_kinds.version_id',
      'revision_comparisons.older_version_id',
      'revision_comparisons.version_id',
    ])
  })
})
