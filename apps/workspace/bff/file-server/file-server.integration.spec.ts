/**
 * @vitest-environment node
 *
 * An office’s file server, from the program’s requests to the documents in the project, against a REAL
 * Postgres through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/file-server/file-server.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FakeProgram, type Send } from './testing/program'
import { storedFiles } from './testing/stored-files'
import type { KeptFile } from './wire'

const access = vi.hoisted(() => ({ closed: false, strangers: new Set<string>() }))
vi.mock('next/server', async (original) => ({ ...(await original<object>()), connection: async () => undefined }))
vi.mock('@/lib/authz/projects', async (original) => ({
  ...(await original<object>()),
  requireProjectAccess: vi.fn(async (session: { userId: string }) => {
    if (access.strangers.has(session.userId)) throw new NotFoundError()
    return { role: 'project-editor', closed: access.closed, readsBecauseClosed: access.closed }
  }),
}))
vi.mock('@/lib/projects/service', async (original) => ({
  ...(await original<object>()),
  listProjects: async ({ organizationId }: { organizationId: string }) => (await import('@/lib/projects/repository')).listProjectsInOrg(organizationId),
  projectsHolding: async (_session: unknown, projects: readonly unknown[]) => projects,
}))
const limits = vi.hoisted(() => ({ on: false }))
vi.mock('@/lib/limits/enforce', async (original) => {
  const real = await original<typeof import('@/lib/limits/enforce')>()
  return { ...real, enforceLimit: async (...asked: Parameters<typeof real.enforceLimit>) => (limits.on ? real.enforceLimit(...asked) : undefined) }
})
const memberships = vi.hoisted(() => new Map<string, object>())
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: async ({ userId }: { userId: string }) => memberships.get(userId) ?? null }))
const store = vi.hoisted(() => ({ files: null as unknown }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<object>()), get files() { return store.files } }))
vi.mock('@/lib/files/declaration', async (original) => ({ ...(await original<object>()), declareDocuments: async () => undefined }))
vi.mock('@/lib/authz/folder-access', async (original) => ({ ...(await original<object>()), clearanceOf: async () => ({ levels: {}, seesEverything: true }) }))
const recordAuditEvent = vi.hoisted(() => vi.fn(async (_event: { action: string }) => undefined))
vi.mock('@/lib/audit/service', async (original) => ({ ...(await original<object>()), recordAuditEvent, recordAuditEventAfterCommit: () => undefined }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_file_server_${Date.now()}`
const REQUEST = () => new Request('https://office.test/api')
const sessionOf = (userId: string, over: Partial<AuthorizedSession> = {}): AuthorizedSession => ({
  userId,
  email: `${userId}@office.example`,
  name: null,
  organizationName: 'Berger Architekten',
  accessToken: '',
  organizationId: ORG,
  organizationMembershipId: `om_${userId}`,
  role: 'member',
  permissions: [],
  featureFlags: ['file-server'],
  ...over,
})
const ADMIN = sessionOf('user_admin', { permissions: ['org:settings:manage'] })
const ANNA = sessionOf('user_anna')
const BEN = sessionOf('user_ben')
const LINDENGASSE = 'Projekte/2024_017 Lindengasse'
const SECTION = '/server/2024_017 Lindengasse/Pläne/S-101_D.pdf'

const refusalOf = async (asked: Promise<unknown>): Promise<ApiError> => {
  const error = await asked.then(
    () => null,
    (thrown: unknown) => thrown
  )
  if (!(error instanceof ApiError)) throw new Error(`expected a refusal, got ${String(error)}`)
  return error
}
const reasonOf = async (asked: Promise<unknown>) => ((await refusalOf(asked)).details as { reason?: string } | undefined)?.reason

/** Every operation as a request of the person it is given: inside their office. */
const asRequests = <Service extends object>(service: Service, inOffice: (session: AuthorizedSession, run: () => Promise<unknown>) => Promise<unknown>): Service =>
  new Proxy(service, {
    get: (target, name) => {
      const operation = Reflect.get(target, name) as (session: AuthorizedSession, ...rest: unknown[]) => Promise<unknown>
      return (session: AuthorizedSession, ...rest: unknown[]) => inOffice(session, () => operation(session, ...rest))
    },
  })

describe('the file server suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (process.env.RLS_SUITE_REQUIRED) expect(url).toBeTruthy()
  })
})

describe.skipIf(!url)('an office’s file server, against Postgres', () => {
  let service: typeof import('./service')
  let connection: typeof import('./connection-service')
  let calls: typeof import('./call-repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let send: Send
  let projectId = ''
  let stored = storedFiles()
  const programs: FakeProgram[] = []

  const execute = async <T>(query: ReturnType<typeof sql>, organizationId = ORG): Promise<T[]> =>
    [...((await withTenant({ organizationId, userId: ANNA.userId }, () => db.execute(query))) as unknown as T[])]

  async function newProject(name: string, organizationId = ORG): Promise<string> {
    const [{ id }] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${organizationId}, ${name}, ${ADMIN.userId}, ${`c_${randomUUID()}`}) RETURNING id`,
      organizationId
    )
    return id
  }

  async function connected(name = 'SRV-BUERO'): Promise<{ program: FakeProgram; serverId: string }> {
    const program = new FakeProgram(send, name)
    programs.push(program)
    program.write(`${LINDENGASSE}/Pläne/S-101_D.pdf`, 'Schnitt A-A, Index D')
    program.write(`${LINDENGASSE}/Pläne/S-101_C.pdf`, 'Schnitt A-A, Index C', '2026-10-01T08:00:00.000Z')
    program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'Die Tür T04 wird als EI2 30-C ausgeführt.', '2026-12-11T15:40:00.000Z')
    const { code } = await connection.createConnectCode(ADMIN)
    expect((await program.connect(code)).status).toBe(200)
    const { servers } = await connection.listFileServers(ADMIN)
    const serverId = servers.find((server) => server.name === name)!.id
    program.start()
    return { program, serverId }
  }

  async function linked(name?: string) {
    const server = await connected(name)
    await connection.linkFolder(ADMIN, projectId, { serverId: server.serverId, folder: LINDENGASSE })
    return server
  }

  const keep = async (session: AuthorizedSession, ...paths: string[]): Promise<KeptFile[]> => (await service.keepServerFiles(session, projectId, { paths }, REQUEST())).files
  const waitingCalls = async () => Number((await execute<{ count: string }>(sql`SELECT count(*) FROM file_server_calls`))[0].count)
  const documentsNow = () => execute<{ id: string; filename: string; origin_path: string }>(sql`SELECT id, filename, origin_path FROM documents WHERE project_id = ${projectId} ORDER BY filename`)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    vi.stubEnv('REQUIRE_AUTH', 'true')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    const inOffice = ({ organizationId, userId }: AuthorizedSession, run: () => Promise<unknown>) => withTenant({ organizationId, userId }, run)
    service = asRequests(await import('./service'), inOffice)
    connection = asRequests(await import('./connection-service'), inOffice)
    calls = await import('./call-repository')
    const routes = {
      connection: await import('@/app/api/file-server/connection/route'),
      sync: await import('@/app/api/file-server/sync/route'),
      result: await import('@/app/api/file-server/calls/[callId]/result/route'),
      file: await import('@/app/api/file-server/calls/[callId]/files/[index]/route'),
    }
    send = async (method, path, init = {}) => {
      const request = new Request(`https://office.test/api/file-server${path}`, { method, ...init })
      const [, kind, callId, part, index] = path.split('/')
      const route = (kind === 'calls' ? (part === 'result' ? routes.result : routes.file) : kind === 'sync' ? routes.sync : routes.connection) as unknown as Record<
        string,
        (request: Request, context: object) => Promise<Response>
      >
      return route[method](request, { params: Promise.resolve({ callId, index }) })
    }
  })

  beforeEach(async () => {
    access.closed = false
    limits.on = false
    access.strangers.clear()
    memberships.clear()
    memberships.set(ADMIN.userId, ADMIN)
    stored = storedFiles()
    store.files = stored.files
    recordAuditEvent.mockClear()
    projectId = await newProject('Lindengasse 12')
  })

  afterEach(async () => {
    await Promise.all(programs.splice(0).map((program) => program.stop()))
    await execute(sql`DELETE FROM file_servers`)
    await execute(sql`DELETE FROM file_server_codes`)
    await execute(sql`DELETE FROM file_server_keeps`)
    await execute(sql`DELETE FROM projects`)
  })

  afterAll(() => vi.unstubAllEnvs())

  describe('connecting', () => {
    it('takes a code once, however it is typed, and keeps neither the code nor the token', async () => {
      const program = new FakeProgram(send)
      const { code } = await connection.createConnectCode(ADMIN)
      expect(code).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){3}$/)
      expect(JSON.stringify(await execute(sql`SELECT * FROM file_server_codes`))).not.toContain(code.slice(0, 5))
      const answer = await program.connect(code.toLowerCase().replaceAll('-', ' '))
      expect(await answer.json()).toEqual({ token: program.token, organizationName: 'Berger Architekten' })
      expect(JSON.stringify(await execute(sql`SELECT * FROM file_servers`))).not.toContain(program.token)
      expect((await new FakeProgram(send).connect(code)).status).toBe(401)
      expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'file_server.connected' }))
    })

    it('refuses a code whose maker is no administrator any more, one that is too old and one nobody made', async () => {
      const { code } = await connection.createConnectCode(ADMIN)
      memberships.set(ADMIN.userId, { ...ADMIN, permissions: [] })
      expect((await new FakeProgram(send).connect(code)).status).toBe(401)
      memberships.set(ADMIN.userId, ADMIN)
      await execute(sql`UPDATE file_server_codes SET expires_at = now() - interval '1 minute'`)
      expect((await new FakeProgram(send).connect(code)).status).toBe(401)
      expect((await new FakeProgram(send).connect('7K3QD-M9XTB-4RWHZ-P2VCE')).status).toBe(401)
    })

    it('lets nobody guess codes one after another', async () => {
      limits.on = true
      const tried: number[] = []
      for (let guess = 0; guess < 8; guess += 1) tried.push((await new FakeProgram(send).connect('7K3QD-M9XTB-4RWHZ-P2VCE')).status)
      expect(tried.slice(0, 5)).toEqual([401, 401, 401, 401, 401])
      expect(tried.at(-1)).toBe(429)
    })

    it('is only for administrators, and off without the flag', async () => {
      expect((await refusalOf(connection.createConnectCode(ANNA))).status).toBe(403)
      expect(await reasonOf(connection.createConnectCode({ ...ADMIN, featureFlags: [] }))).toBe('feature-disabled')
      expect(await reasonOf(service.browseServer({ ...ANNA, featureFlags: [] }, projectId, { how: 'list', path: '/server/' }))).toBe('feature-disabled')
    })

    it('keeps the links of a server that signed off and is set up again', async () => {
      const { program, serverId } = await linked()
      await program.stop()
      expect((await program.leave()).status).toBe(204)
      expect((await program.leave()).status).toBe(401)
      const [away] = await service.linkedFolders(ANNA, projectId)
      expect(away).toMatchObject({ connected: false, awaySince: expect.any(String) })
      const again = new FakeProgram(send)
      await again.connect((await connection.createConnectCode(ADMIN)).code)
      expect(await service.linkedFolders(ANNA, projectId)).toMatchObject([{ serverId, connected: true, awaySince: null }])
    })

    it('tells two servers of one name apart while both answer', async () => {
      await connected()
      const other = new FakeProgram(send)
      other.folders = [{ name: 'Archiv', saves: false, problem: null }]
      await other.connect((await connection.createConnectCode(ADMIN)).code)
      expect((await connection.listFileServers(ADMIN)).servers.map(({ name }) => name)).toEqual(['SRV-BUERO', 'SRV-BUERO (2)'])
    })
  })

  describe('linking', () => {
    it('shows the folders with their likely project and what they are linked to', async () => {
      const { program, serverId } = await connected()
      program.write('Projekte/2019_004 Seestadt/a.pdf', 'x')
      expect(await connection.browseForLinking(ADMIN, serverId)).toMatchObject({ path: '', folders: [{ folder: 'Projekte' }], complete: true })
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      const { folders } = await connection.browseForLinking(ADMIN, serverId, 'Projekte')
      expect(folders).toMatchObject([
        { folder: LINDENGASSE, name: '2024_017 Lindengasse', files: 3, linkedTo: [{ projectId }], likely: [{ projectId, projectName: 'Lindengasse 12' }] },
        { folder: 'Projekte/2019_004 Seestadt', linkedTo: [], likely: [] },
      ])
    })

    it('links a folder that is there, once, and only for administrators', async () => {
      const { serverId } = await connected()
      const link = { serverId, folder: LINDENGASSE }
      expect((await refusalOf(connection.linkFolder(ANNA, projectId, link))).status).toBe(403)
      await connection.linkFolder(ADMIN, projectId, link)
      expect(await connection.linkFolder(ADMIN, projectId, link)).toHaveLength(1)
      expect(await reasonOf(connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/Weg' }))).toBe('folder_gone')
      expect(await reasonOf(connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Buchhaltung' }))).toBe('folder_not_shared')
      expect((await refusalOf(connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/../Buchhaltung' }))).status).toBe(400)
      expect(await connection.unlinkFolder(ADMIN, projectId, link)).toEqual([])
      expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/' }))).toBe('no_linked_folder')
    })

    it('gives two folders of one name two names', async () => {
      const { program, serverId } = await linked()
      program.write('Projekte/Alt/2024_017 Lindengasse/Alt.pdf', 'alt')
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/Alt/2024_017 Lindengasse' })
      expect((await service.linkedFolders(ANNA, projectId)).map(({ path }) => path)).toEqual(['/server/2024_017 Lindengasse', '/server/2024_017 Lindengasse (2)'])
      expect(await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse (2)' })).toMatchObject({ entries: [{ path: '/server/2024_017 Lindengasse (2)/Alt.pdf' }] })
    })

    it('ends with the server: links, waiting calls and its access', async () => {
      const { program, serverId } = await linked()
      program.before = () => new Promise(() => undefined)
      const asked = reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      await vi.waitFor(async () => expect(await waitingCalls()).toBe(1))
      await connection.disconnectFileServer(ADMIN, serverId)
      expect(await asked).toBe('disconnected')
      expect((await program.syncing()).status).toBe(401)
      expect(await service.linkedFolders(ANNA, projectId)).toEqual([])
      programs.length = 0
    })
  })

  describe('looking', () => {
    it('lists, finds by name, finds wording and reads, with paths that can be passed back', async () => {
      await linked()
      const root = await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/' })
      expect(root).toMatchObject({ folders: [{ path: '/server/2024_017 Lindengasse', serverName: 'SRV-BUERO', connected: true }], total: 1, complete: true })
      expect(await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })).toMatchObject({ entries: [{ path: SECTION, kind: 'file' }, {}], total: 2 })
      expect(await service.browseServer(ANNA, projectId, { how: 'glob', path: '/server/', pattern: '**/*_D.pdf' })).toMatchObject({ files: [{ path: SECTION }], total: 1 })
      expect(await service.browseServer(ANNA, projectId, { how: 'grep', path: '/server/', pattern: 'T04' })).toMatchObject({
        files: [{ path: '/server/2024_017 Lindengasse/Protokoll 14.pdf', pages: [1] }],
        searched: 3,
        without_text: { count: 1, paths: ['/server/2024_017 Lindengasse/Scan 1972.pdf'] },
      })
      expect(await service.browseServer(ANNA, projectId, { how: 'read', paths: [SECTION, '/server/2024_017 Lindengasse/weg.pdf', '/server/anderswo/x.pdf'] })).toMatchObject({
        files: [{ path: SECTION, text: [{ page: 1, text: 'Schnitt A-A, Index D' }] }, { problem: 'not_found' }, { path: '/server/anderswo/x.pdf', problem: 'not_found' }],
      })
      expect(await waitingCalls()).toBe(0)
      expect(await execute(sql`SELECT * FROM file_server_answers`)).toEqual([])
    })

    it('reaches nothing outside the linked folder', async () => {
      const { program } = await linked()
      for (const path of ['/server/2024_017 Lindengasse/../2019_004 Seestadt', '/server/Projekte', '/project/x']) {
        expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path }))).toBe('unknown_path')
      }
      expect(program.answered.every((call) => call.arguments.folder === LINDENGASSE)).toBe(true)
    })

    it('is for the people of the project, and not for the office that reads it because it is closed', async () => {
      await linked()
      access.strangers.add(BEN.userId)
      expect((await refusalOf(service.browseServer(BEN, projectId, { how: 'list', path: '/server/' }))).status).toBe(404)
      access.closed = true
      expect(await service.linkedFolders(ANNA, projectId)).toEqual([])
      expect(await reasonOf(service.readServerFile(ANNA, projectId, SECTION))).toBe('no_linked_folder')
    })

    it('answers many questions side by side', async () => {
      const { program } = await linked()
      let atOnce = 0
      let most = 0
      program.before = async () => {
        most = Math.max(most, (atOnce += 1))
        await new Promise((resolve) => setTimeout(resolve, 100))
        atOnce -= 1
      }
      const answers = await Promise.all(Array.from({ length: 24 }, () => service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' })))
      expect(answers.every((answer) => answer.total === 2)).toBe(true)
      expect(most).toBeGreaterThan(3)
      expect(most).toBeLessThanOrEqual(8)
    })

    it('hands out no more questions than the program has room for', async () => {
      const { program, serverId } = await linked()
      await program.stop()
      await execute(sql`INSERT INTO file_server_calls (server_id, organization_id, asked_by, tool, arguments, deadline_at) SELECT ${serverId}, ${ORG}, 'x', 'list', '{}', now() + interval '1 minute' FROM generate_series(1, 30)`)
      const again = new FakeProgram(send)
      again.token = program.token
      expect((await again.once({ free: 5 })).calls).toHaveLength(5)
      expect((await again.once({ free: 0 })).calls).toHaveLength(0)
      expect((await again.once({ free: 8 })).calls).toHaveLength(8)
    })

    it('carries an answer of several megabytes and keeps none of it', async () => {
      const { program } = await linked()
      const long = 'Wand '.repeat(1_400_000)
      program.write(`${LINDENGASSE}/lang.txt`, long)
      const { files } = (await service.browseServer(ANNA, projectId, { how: 'read', path: '/server/2024_017 Lindengasse/lang.txt' })) as { files: { text: { text: string }[] }[] }
      expect(files[0].text[0].text).toHaveLength(long.length)
      expect(await execute(sql`SELECT * FROM file_server_answers`)).toEqual([])
    })

    it('says at once that the program was restarted, and that the server is away', async () => {
      const { program, serverId } = await linked()
      await program.stop()
      const asked = refusalOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      const again = new FakeProgram(send)
      again.token = program.token
      await vi.waitFor(async () => expect((await again.once()).calls).toHaveLength(1))
      await execute(sql`UPDATE file_server_calls SET started_at = now() - interval '6 seconds'`)
      await again.once()
      expect((await asked).message).toContain('restarted')
      await execute(sql`UPDATE file_servers SET last_seen_at = now() - interval '2 minutes' WHERE id = ${serverId}`)
      const away = await refusalOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      expect(away.details).toMatchObject({ reason: 'server_away', server: 'SRV-BUERO', since: expect.any(String) })
    })

    it('takes a question back when nobody waits for it any more, with the file it brought', async () => {
      const { program } = await linked()
      const giveUp = new AbortController()
      const sentBefore = program.sentAs
      program.before = async (call) => {
        const outcome = await program.outcomeOf(call)
        giveUp.abort()
        await vi.waitFor(async () => expect(await waitingCalls()).toBe(0))
        return outcome
      }
      expect(program.sentAs).toBe(sentBefore)
      await refusalOf(service.stageServerFile(ANNA, projectId, SECTION, giveUp.signal))
      expect(stored.staged()).toBe(0)
    })

    it('tells a folder that is gone, a drive that is away and one no longer shared', async () => {
      const { program } = await linked()
      const ask = () => reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      program.disk.clear()
      expect(await ask()).toBe('folder_gone')
      program.folders = [{ name: 'Projekte', saves: true, problem: 'unreachable' }]
      await program.once({ free: 0 })
      expect(await ask()).toBe('folder_unreachable')
      program.folders = [{ name: 'Archiv', saves: true, problem: null }]
      await program.once({ free: 0 })
      expect(await ask()).toBe('folder_not_shared')
    })

    it('refuses what the server cannot do in words', async () => {
      await linked()
      const ask = (question: Record<string, unknown>) => refusalOf(service.browseServer(ANNA, projectId, { path: '/server/', ...question } as never))
      expect((await ask({ how: 'tree' })).message).toContain('`list` with `depth`')
      expect((await ask({ how: 'revisions' })).message).toContain('names and dates')
      expect((await ask({ how: 'list', doc_class: 'plan' })).message).toContain('`doc_class`')
      expect((await ask({ how: 'grep' })).message).toContain('pattern')
    })
  })

  describe('a file itself', () => {
    it('streams through and is staged for a look, and only the look keeps it for the hour', async () => {
      await linked()
      const file = await service.readServerFile(ANNA, projectId, SECTION)
      expect(file).toMatchObject({ name: 'S-101_D.pdf', mimeType: 'application/pdf', modified: '2026-11-20T08:00:00.000Z' })
      expect(await new Response(file.stream).text()).toBe('Schnitt A-A, Index D')
      expect(stored.staged()).toBe(0)
      const { stagedFileId, name } = await service.stageServerFile(ANNA, projectId, SECTION)
      expect(name).toBe('S-101_D.pdf')
      expect(stored.holds(stagedFileId)).toBe(true)
      const { isLiveUploadLink } = await import('@/lib/documents/upload-link-stagings')
      expect(await isLiveUploadLink(ORG, ANNA.userId, stagedFileId)).toBe(true)
      expect(await isLiveUploadLink(ORG, BEN.userId, stagedFileId)).toBe(false)
    })

    it('is refused when it did not arrive as it left, or is a folder', async () => {
      const { program } = await linked()
      program.sentAs = (bytes) => bytes.slice(1)
      expect(await reasonOf(service.readServerFile(ANNA, projectId, SECTION))).toBe('damaged')
      expect(stored.staged()).toBe(0)
      expect(await reasonOf(service.readServerFile(ANNA, projectId, '/server/2024_017 Lindengasse'))).toBe('not_a_file')
    })
  })

  describe('keeping', () => {
    it('files it once, answers the same document again, and files a change as its next version', async () => {
      const { program } = await linked()
      const [first] = await keep(ANNA, SECTION)
      expect(first).toMatchObject({ path: SECTION, status: 'kept', name: 'S-101_D.pdf', documentId: expect.any(String) })
      const { documentId } = first
      const sends = () => program.answered.filter(({ name }) => name === 'send').length
      const before = sends()
      expect(await keep(BEN, SECTION)).toMatchObject([{ status: 'already_there', documentId }])
      expect(sends()).toBe(before)
      program.write(`${LINDENGASSE}/Pläne/S-101_D.pdf`, 'Schnitt A-A, Index D', '2026-12-01T08:00:00.000Z')
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'already_there', documentId }])
      program.write(`${LINDENGASSE}/Pläne/S-101_D.pdf`, 'Schnitt A-A, Index D, korrigiert', '2026-12-02T08:00:00.000Z')
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'new_version', documentId }])
      expect(await documentsNow()).toMatchObject([{ id: documentId, filename: 'S-101_D.pdf', origin_path: `${LINDENGASSE}/Pläne/S-101_D.pdf` }])
      const versions = await execute(sql`SELECT version_id, sha256 FROM file_server_kept_files WHERE document_id = ${documentId}`)
      expect(versions).toHaveLength(2)
      const { serverOriginOf } = await import('./server-origin')
      expect(await serverOriginOf(ORG, documentId!)).toMatchObject({ serverName: 'SRV-BUERO', path: `${LINDENGASSE}/Pläne/S-101_D.pdf`, modified: '2026-12-02T08:00:00.000Z', keptBy: ANNA.userId, versionId: expect.any(String) })
      expect(stored.staged()).toBe(0)
    })

    it('makes one document when two people keep the same file at once', async () => {
      await linked()
      const kept = (await Promise.all([keep(ANNA, SECTION), keep(BEN, SECTION), keep(ANNA, SECTION)])).flat()
      expect(new Set(kept.map(({ documentId }) => documentId)).size).toBe(1)
      expect(kept.map(({ status }) => status).toSorted()).toEqual(['already_there', 'already_there', 'kept'])
      expect(await documentsNow()).toHaveLength(1)
    })

    it('files the others when one fails, and says why it did', async () => {
      const { program } = await linked()
      program.write(`${LINDENGASSE}/leer.pdf`, '').write(`${LINDENGASSE}/setup.exe`, 'MZ')
      const [plan, gone, empty, program_, folder] = await keep(ANNA, SECTION, '/server/2024_017 Lindengasse/weg.pdf', '/server/2024_017 Lindengasse/leer.pdf', '/server/2024_017 Lindengasse/setup.exe', '/server/2024_017 Lindengasse')
      expect(plan.status).toBe('kept')
      expect(gone).toMatchObject({ status: 'failed', documentId: null, reason: expect.stringContaining('not on the server') })
      expect(empty).toMatchObject({ status: 'failed', reason: expect.stringContaining('empty') })
      expect(program_).toMatchObject({ status: 'failed', reason: expect.stringContaining('not permitted') })
      expect(folder).toMatchObject({ status: 'failed', reason: expect.stringContaining('is a folder') })
    })

    it('keeps two files of one name side by side and says so, and takes the same file for the same', async () => {
      const { program } = await linked()
      program.write(`${LINDENGASSE}/Alt/S-101_D.pdf`, 'ein anderer Schnitt').write(`${LINDENGASSE}/Kopie/S-101_D.pdf`, 'Schnitt A-A, Index D')
      const [first] = await keep(ANNA, SECTION)
      const [other] = await keep(ANNA, '/server/2024_017 Lindengasse/Alt/S-101_D.pdf')
      expect(other).toMatchObject({ status: 'kept', reason: expect.stringContaining('S-101_D.pdf') })
      expect(other.name).not.toBe('S-101_D.pdf')
      expect(await keep(ANNA, '/server/2024_017 Lindengasse/Kopie/S-101_D.pdf')).toMatchObject([{ status: 'already_there', documentId: first.documentId }])
      expect(await documentsNow()).toHaveLength(2)
    })

    it('files it anew once the document was deleted, and knows it again after the server was connected anew', async () => {
      const { serverId } = await linked()
      const [first] = await keep(ANNA, SECTION)
      await connection.disconnectFileServer(ADMIN, serverId)
      await linked()
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'already_there', documentId: first.documentId }])
      await execute(sql`DELETE FROM documents WHERE id = ${first.documentId}`)
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'kept' }])
    })
  })

  describe('saving', () => {
    async function document(): Promise<string> {
      const [{ documentId }] = await keep(ANNA, SECTION)
      expect((await refusalOf(service.saveToServer(ANNA, projectId, { documentId: documentId!, path: '/server/2024_017 Lindengasse/Protokolle' }, REQUEST()))).status).toBe(404)
      await execute(sql`UPDATE documents SET status = 'completed', screened_hash = content_hash WHERE id = ${documentId}`)
      return documentId!
    }

    it('puts a document of the project into a folder, never over a file, and only where the office allowed it', async () => {
      const { program } = await linked()
      const documentId = await document()
      const save = (path: string, name?: string) => service.saveToServer(ANNA, projectId, { documentId, path, name }, REQUEST())
      expect(await save('/server/2024_017 Lindengasse/Protokolle', 'Schnitt für Bauamt')).toMatchObject({ path: '/server/2024_017 Lindengasse/Protokolle/Schnitt für Bauamt.pdf', name: 'Schnitt für Bauamt.pdf' })
      expect(new TextDecoder().decode(program.disk.get(`${LINDENGASSE}/Protokolle/Schnitt für Bauamt.pdf`)?.bytes)).toBe('Schnitt A-A, Index D')
      expect(await reasonOf(save('/server/2024_017 Lindengasse/Pläne'))).toBe('exists')
      program.folders = [{ name: 'Projekte', saves: false, problem: null }]
      await program.once({ free: 0 })
      expect(await reasonOf(save('/server/2024_017 Lindengasse'))).toBe('saving_not_allowed')
      expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'file_server.file_saved' }))
    })
  })

  describe('between offices', () => {
    it('no office sees another’s server, links or calls', async () => {
      const { serverId } = await linked()
      const other = { ...ADMIN, organizationId: `${ORG}_other` }
      expect((await connection.listFileServers(other)).servers).toEqual([])
      expect((await refusalOf(connection.disconnectFileServer(other, serverId))).status).toBe(404)
      expect(await reasonOf(service.browseServer(other, projectId, { how: 'list', path: '/server/' }))).toBe('no_linked_folder')
      const theirs = await newProject('Fremd', other.organizationId)
      expect((await refusalOf(connection.linkFolder(other, theirs, { serverId, folder: LINDENGASSE }))).status).toBe(404)
      await expect(execute(sql`INSERT INTO file_server_links (project_id, server_id, folder, organization_id, linked_by) VALUES (${theirs}, ${serverId}, 'Projekte', ${other.organizationId}, 'x')`, other.organizationId)).rejects.toThrow()
    })
  })

  it('sweeps calls nobody came back for, codes and holds that ran out', async () => {
    const { program } = await linked()
    await program.stop()
    await connection.createConnectCode(ADMIN)
    await execute(sql`INSERT INTO file_server_calls (server_id, organization_id, asked_by, tool, arguments, deadline_at) SELECT id, organization_id, 'x', 'list', '{}', now() - interval '3 minutes' FROM file_servers`)
    await execute(sql`INSERT INTO file_server_calls (server_id, organization_id, asked_by, tool, arguments, deadline_at) SELECT id, organization_id, 'x', 'list', '{}', now() + interval '1 minute' FROM file_servers`)
    await execute(sql`UPDATE file_server_codes SET expires_at = now() - interval '1 minute'`)
    await calls.sweepAbandoned(new Date())
    expect(await waitingCalls()).toBe(1)
    expect(await execute(sql`SELECT * FROM file_server_codes`)).toEqual([])
  })
})
