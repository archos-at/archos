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
import type { ServerQuestion } from './service'
import type { InProject, KeptFile } from './wire'

const access = vi.hoisted(() => ({ closed: false, strangers: new Set<string>(), unseen: new Set<string>() }))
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
  listProjects: async ({ organizationId }: { organizationId: string }) => (await (await import('@/lib/projects/repository')).listProjectsInOrg(organizationId)).filter(({ id }) => !access.unseen.has(id)),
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
const recordAuditEvent = vi.hoisted(() => vi.fn(async (_event: { action: string; metadata?: Record<string, unknown> }) => undefined))
vi.mock('@/lib/audit/service', async (original) => ({ ...(await original<object>()), recordAuditEvent, recordAuditEventOrThrow: recordAuditEvent, recordAuditEventAfterCommit: () => undefined }))

const background = vi.hoisted(() => ({ on: false }))
vi.mock('./recognise', async (original) => {
  const real = await original<typeof import('./recognise')>()
  return { ...real, lookSoon: (...asked: Parameters<typeof real.lookSoon>) => (background.on ? real.lookSoon(...asked) : undefined) }
})
vi.mock('@/lib/upload-screening/quarantine-reviewers', async (original) => ({
  ...(await original<object>()),
  maySeeHeld: async ({ userId }: { userId: string }, { createdBy }: { createdBy: string }) => userId === createdBy,
  shelfReaderFor: async ({ userId }: { userId: string }) => (userId === 'user_admin' ? { kind: 'reviewer' } : { kind: 'member', userId }),
}))
const openInstaller = vi.hoisted(() => vi.fn())
const latestVersion = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null))
const currentOffer = vi.hoisted(() => vi.fn(async (): Promise<import('./wire').FileServerOffer> => ({ installers: [], containerImage: null })))
vi.mock('./release', async (original) => ({ ...(await original<object>()), openInstaller, latestVersion, currentOffer }))
vi.mock('@/lib/sharing/directory', async (original) => ({
  ...(await original<object>()),
  resolvePeople: async (_office: string, asked: readonly string[]) => new Map(asked.filter((userId) => userId === 'user_admin' || userId === 'user_anna').map((userId) => [userId, { userId, name: userId === 'user_admin' ? 'Paula Berger' : 'Anna Huber', email: null, profilePictureUrl: null }])),
}))

vi.mock('@/lib/organizations/members-holding', () => ({ activeMembersHolding: async () => ['user_admin', 'user_paul'] }))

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

  async function connected(machine?: string): Promise<{ program: FakeProgram; serverId: string }> {
    const program = new FakeProgram(send, 'SRV-BUERO', machine)
    programs.push(program)
    program.write(`${LINDENGASSE}/Pläne/S-101_D.pdf`, 'Schnitt A-A, Index D')
    program.write(`${LINDENGASSE}/Pläne/S-101_C.pdf`, 'Schnitt A-A, Index C', '2026-10-01T08:00:00.000Z')
    program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'Die Tür T04 wird als EI2 30-C ausgeführt.', '2026-12-11T15:40:00.000Z')
    const { code } = await connection.createConnectCode(ADMIN)
    expect((await program.connect(code)).status).toBe(200)
    const [{ id: serverId }] = (await connection.listFileServers(ADMIN)).servers
    program.start()
    return { program, serverId }
  }

  async function linked(machine?: string, prepare: (program: FakeProgram) => void = () => undefined) {
    const server = await connected(machine)
    prepare(server.program)
    await connection.linkFolder(ADMIN, projectId, { serverId: server.serverId, folder: LINDENGASSE })
    return server
  }

  const keep = async (session: AuthorizedSession, ...paths: string[]): Promise<KeptFile[]> => (await service.keepServerFiles(session, projectId, { paths }, REQUEST())).files
  const keepIn = async (folderId: string | null, ...paths: string[]): Promise<KeptFile[]> => (await service.keepServerFiles(ANNA, projectId, { paths, folderId }, REQUEST())).files
  const foldersNow = async () => (await execute<{ id: string; name: string; parent_id: string | null }>(sql`SELECT id, name, parent_id FROM project_folders WHERE project_id = ${projectId} ORDER BY name`))
  const folderOf = async (documentId: string | null) => (await execute<{ folder_id: string | null }>(sql`SELECT folder_id FROM documents WHERE id = ${documentId}`))[0].folder_id
  async function newFolder(name: string, parentId: string | null = null): Promise<string> {
    const { ensureProjectFolderPaths } = await import('@/lib/projects/folder-service')
    const made = await withTenant({ organizationId: ORG, userId: ANNA.userId }, () => ensureProjectFolderPaths({ projectId, parentId, paths: [name] }, ANNA))
    if (!made.ok) throw new Error('no folder was made')
    return made.folderIdByPath[name]
  }
  const waitingCalls = async () => Number((await execute<{ count: string }>(sql`SELECT count(*) FROM file_server_calls`))[0].count)
  const givenASecondAgo = () => execute(sql`UPDATE file_server_calls SET started_at = started_at - interval '1 second' WHERE status = 'running'`)
  const documentsNow = () => execute<{ id: string; filename: string; origin_path: string }>(sql`SELECT id, filename, origin_path FROM documents WHERE project_id = ${projectId} ORDER BY filename`)

  const PLAN = 'Schnitt A-A, Index D'
  const IN_PLANS = `${LINDENGASSE}/Pläne/S-101_D.pdf`
  const originNow = async (session: AuthorizedSession, documentId: string, signal?: AbortSignal) =>
    withTenant({ organizationId: ORG, userId: session.userId }, async () => (await import('./server-origin')).originNow(session, documentId, signal))

  async function uploaded(name = 'S-101_D.pdf', text = PLAN, over: object = {}): Promise<string> {
    const { uploadDocument } = await import('@/lib/documents/shelf-upload')
    const { documentId } = await withTenant({ organizationId: ORG, userId: ANNA.userId }, () =>
      uploadDocument(ANNA, { projectId, file: new File([text], name, { type: 'application/pdf' }), folderId: null, onConflict: 'keep_both', ...over }, REQUEST())
    )
    await execute(sql`UPDATE documents SET screening_outcome = 'clean', screened_hash = content_hash WHERE id = ${documentId}`)
    return documentId
  }
  const allChecked = () => execute(sql`UPDATE documents SET screening_outcome = 'clean', screened_hash = content_hash`)
  const newer = (session: AuthorizedSession) => service.newerOnServer(session, projectId)
  const linksOf = (documentId: string) => execute<{ path: string; kept_by: string }>(sql`SELECT path, kept_by FROM file_server_kept_files WHERE document_id = ${documentId} ORDER BY kept_at`)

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
      invitation: await import('@/app/api/file-server/invitation/route'),
      program: await import('@/app/api/file-server/invitation/[system]/route'),
      sync: await import('@/app/api/file-server/sync/route'),
      result: await import('@/app/api/file-server/calls/[callId]/result/route'),
      file: await import('@/app/api/file-server/calls/[callId]/file/route'),
    }
    send = async (method, path, init = {}) => {
      const request = new Request(`https://office.test/api/file-server${path}`, { method, ...init })
      const [, kind, callId, part] = path.split('/')
      const route = (kind === 'calls' ? (part === 'result' ? routes.result : routes.file) : kind === 'invitation' ? (callId ? routes.program : routes.invitation) : kind === 'sync' ? routes.sync : routes.connection) as unknown as Record<
        string,
        (request: Request, context: object) => Promise<Response>
      >
      return route[method](request, { params: Promise.resolve({ callId, system: callId }) })
    }
  })

  beforeEach(async () => {
    access.closed = false
    background.on = false
    limits.on = false
    access.strangers.clear()
    access.unseen.clear()
    memberships.clear()
    memberships.set(ADMIN.userId, ADMIN)
    stored = storedFiles()
    store.files = stored.files
    recordAuditEvent.mockClear()
    openInstaller.mockReset().mockImplementation(async () => ({ body: new Response('program').body, bytes: 7, extension: '.exe' }))
    projectId = await newProject('Lindengasse 12')
  })

  afterEach(async () => {
    await Promise.all(programs.splice(0).map((program) => program.stop()))
    await execute(sql`DELETE FROM file_servers`)
    await execute(sql`DELETE FROM file_server_codes`)
    await execute(sql`DELETE FROM file_server_keeps`)
    await execute(sql`DELETE FROM inbox_items`)
    await execute(sql`DELETE FROM projects`)
  })

  afterAll(() => vi.unstubAllEnvs())

  describe('the next step on the start page', () => {
    const next = async (session = ADMIN) => (await import('./start-offer')).nextFileServerStep(session)

    it('leads an administrator to connecting, then to the folders, and nobody else', async () => {
      expect(await next()).toBeNull()
      currentOffer.mockResolvedValue({ installers: [], containerImage: 'registry.example/file-server' })
      expect([await next(), await next(ANNA)]).toEqual([{ step: 'connect' }, null])
      await connection.createConnectCode(ADMIN, { asLink: true })
      expect(await next()).toBeNull()
      const { serverId } = await linked()
      expect(await next()).toBeNull()
      await execute(sql`DELETE FROM file_server_links`)
      expect([await next(), await next(ANNA)]).toEqual([{ step: 'link', serverId, serverName: expect.any(String) }, null])
      currentOffer.mockResolvedValue({ installers: [], containerImage: null })
    })
  })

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
      expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'file_server.connected', metadata: expect.objectContaining({ byLink: false }) }))
      expect(await execute(sql`SELECT id FROM inbox_items`)).toEqual([])
    })

    it('says whose code it is as often as somebody asks, and the code stays good', async () => {
      const program = new FakeProgram(send)
      const { code } = await connection.createConnectCode(ADMIN)
      for (let look = 0; look < 2; look += 1) {
        const answer = await program.whose(code)
        expect([answer.status, await answer.json()]).toEqual([200, { organizationName: 'Berger Architekten' }])
      }
      expect(await execute(sql`SELECT * FROM file_servers`)).toEqual([])
      memberships.set(ADMIN.userId, { ...ADMIN, organizationName: null })
      expect((await program.whose(code)).status).toBe(503)
      memberships.set(ADMIN.userId, ADMIN)
      expect((await program.connect(code)).status).toBe(200)
      expect((await program.whose(code)).status).toBe(401)
    })

    it('refuses a code whose maker is no administrator any more, one that is too old and one nobody made', async () => {
      const { code } = await connection.createConnectCode(ADMIN)
      memberships.set(ADMIN.userId, { ...ADMIN, permissions: [] })
      const refused = async (tried: string) => {
        const program = new FakeProgram(send)
        const [connecting, asking] = [await program.connect(tried), await program.whose(tried)]
        expect([connecting.status, asking.status]).toEqual([401, 401])
        expect((await asking.json()).error).toBe((await connecting.json()).error)
      }
      await refused(code)
      memberships.set(ADMIN.userId, ADMIN)
      await execute(sql`UPDATE file_server_codes SET expires_at = now() - interval '1 minute'`)
      await refused(code)
      await refused('7K3QD-M9XTB-4RWHZ-P2VCE')
    })

    it('lets nobody guess codes one after another', async () => {
      limits.on = true
      const tried: number[] = []
      for (let guess = 0; guess < 8; guess += 1) {
        const program = new FakeProgram(send)
        tried.push((await (guess % 2 === 0 ? program.whose : program.connect.bind(program))('7K3QD-M9XTB-4RWHZ-P2VCE')).status)
      }
      expect(tried.slice(0, 5)).toEqual([401, 401, 401, 401, 401])
      expect(tried.at(-1)).toBe(429)
    })

    it('puts a code of its own into the name of each downloaded program, and both connect', async () => {
      const names = []
      for (let download = 0; download < 2; download += 1) {
        const answer = await connection.downloadInstaller(ADMIN, 'windows', new AbortController().signal)
        expect([await answer.text(), answer.headers.get('content-length'), answer.headers.get('cache-control')]).toEqual(['program', '7', 'private, no-store'])
        names.push(answer.headers.get('content-disposition')!)
      }
      const codes = names.map((name) => /filename="[A-Z]+-Server-([0-9A-Z]{5}(?:-[0-9A-Z]{5}){3})\.exe"/.exec(name)![1])
      expect(new Set(codes).size).toBe(2)
      for (const code of codes) expect((await new FakeProgram(send).connect(code)).status).toBe(200)
      expect((await refusalOf(connection.downloadInstaller(ANNA, 'windows', new AbortController().signal))).status).toBe(403)
    })

    describe('by a link, for somebody without an account', () => {
      const invited = (code?: string) => send('GET', '/invitation', { headers: code === undefined ? {} : { authorization: `Bearer ${code}` } })
      const download = (code: string, system = 'windows') =>
        send('POST', `/invitation/${system}`, { body: new URLSearchParams({ code }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
      const ledBack = (answer: Response) => [answer.status, answer.headers.get('location'), answer.headers.get('content-disposition')]
      const REFUSED = [303, '/connect-server?download=failed', null]
      const minutesLeft = async () => (await execute<{ left: number }>(sql`SELECT round(extract(epoch FROM expires_at - now()) / 60)::int AS left FROM file_server_codes`)).map(({ left }) => left)

      it('holds seven days, while any other code holds an hour', async () => {
        await connection.createConnectCode(ADMIN)
        expect(await minutesLeft()).toEqual([60])
        await execute(sql`DELETE FROM file_server_codes`)
        await connection.createConnectCode(ADMIN, { asLink: true })
        expect(await minutesLeft()).toEqual([7 * 24 * 60])
        expect((await refusalOf(connection.createConnectCode(ANNA, { asLink: true }))).status).toBe(403)
      })

      it('names the office and who made it, and hands out the program with that same code, until a server took it', async () => {
        memberships.set(ADMIN.userId, { ...ADMIN, name: 'Paula Berger' })
        const { code, expiresAt } = await connection.createConnectCode(ADMIN, { asLink: true })
        const answer = await invited(code)
        expect([answer.status, await answer.json()]).toEqual([
          200,
          { organizationName: 'Berger Architekten', invitedBy: { name: 'Paula Berger', email: ADMIN.email }, expiresAt, installers: [], containerImage: null },
        ])
        for (let again = 0; again < 2; again += 1) {
          const program = await download(code)
          expect([program.status, await program.text()]).toEqual([200, 'program'])
          expect(program.headers.get('content-disposition')).toContain(`-Server-${code}.exe`)
        }
        expect(await minutesLeft()).toHaveLength(1)
        expect((await new FakeProgram(send).connect(code)).status).toBe(200)
        const used = await invited(code)
        expect([used.status, JSON.stringify(await used.json())]).toEqual([409, expect.stringContaining('link_used')])
        expect(ledBack(await download(code))).toEqual(REFUSED)
        expect((await new FakeProgram(send).connect(code)).status).toBe(401)
      })

      it('tells a stranger nothing, and everybody with a code that does not hold the same', async () => {
        const { code } = await connection.createConnectCode(ADMIN, { asLink: true })
        const said = async (answer: Response) => [answer.status, JSON.stringify({ ...(await answer.json()), requestId: '' })]
        const stranger = await said(await invited())
        expect(stranger[0]).toBe(401)
        expect(stranger[1]).not.toContain('Berger')
        expect(await said(await invited('7K3QD-M9XTB-4RWHZ-P2VCE'))).toEqual(stranger)
        memberships.set(ADMIN.userId, { ...ADMIN, permissions: [] })
        expect(await said(await invited(code))).toEqual(stranger)
        expect(ledBack(await download(code))).toEqual(REFUSED)
        memberships.set(ADMIN.userId, ADMIN)
        await execute(sql`UPDATE file_server_codes SET expires_at = now() - interval '1 minute'`)
        expect(await said(await invited(code))).toEqual(stranger)
        for (const tried of [code, '', '7K3QD-M9XTB-4RWHZ-P2VCE']) expect(ledBack(await download(tried))).toEqual(REFUSED)
      })

      it('names only the office whose code it is', async () => {
        const other = sessionOf('user_other', { organizationId: `${ORG}_other`, organizationName: 'Huber und Partner', permissions: ['org:settings:manage'] })
        memberships.set(other.userId, other)
        const [ours, theirs] = [await connection.createConnectCode(ADMIN, { asLink: true }), await connection.createConnectCode(other, { asLink: true })]
        expect((await (await invited(ours.code)).json()).organizationName).toBe('Berger Architekten')
        expect((await (await invited(theirs.code)).json()).organizationName).toBe('Huber und Partner')
        await execute(sql`DELETE FROM file_server_codes`, `${ORG}_other`)
      })

      it('is not shown while nobody can be named who made it', async () => {
        const { code } = await connection.createConnectCode(ADMIN, { asLink: true })
        for (const unknown of [{ email: null }, { organizationName: null }]) {
          memberships.set(ADMIN.userId, { ...ADMIN, ...unknown })
          expect((await invited(code)).status).toBe(503)
        }
      })

      it('leads back to its page whatever goes wrong with the download', async () => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
        const { code } = await connection.createConnectCode(ADMIN, { asLink: true })
        for (const wrong of [new NotFoundError(), new Error('the store broke off'), new DOMException('gone', 'AbortError')]) {
          openInstaller.mockRejectedValueOnce(wrong)
          expect(ledBack(await download(code))).toEqual(REFUSED)
        }
        expect(ledBack(await send('POST', '/invitation/windows', { body: '{"not":"a form"', headers: { 'content-type': 'application/json' } }))).toEqual(REFUSED)
        expect(JSON.stringify(said.mock.calls)).not.toContain(code)
        said.mockRestore()
        expect((await download(code)).status).toBe(200)
      })

      it('is listed while it is open: who made it and until when, never the code, and no other code', async () => {
        await connection.createConnectCode(ADMIN)
        const { code, expiresAt } = await connection.createConnectCode(ADMIN, { asLink: true })
        const view = await connection.listFileServers(ADMIN)
        expect(view.invitations).toEqual([{ id: expect.stringMatching(/^[0-9a-f]{64}$/), madeBy: 'Paula Berger', expiresAt }])
        expect(JSON.stringify(view)).not.toContain(code)
        expect((await refusalOf(connection.listFileServers(ANNA))).status).toBe(403)
        expect((await new FakeProgram(send).connect(code)).status).toBe(200)
        expect((await connection.listFileServers(ADMIN)).invitations).toEqual([])
      })

      it('is not listed as open once whoever made it may make none', async () => {
        await connection.createConnectCode(ADMIN, { asLink: true })
        memberships.set(ADMIN.userId, { ...ADMIN, permissions: [] })
        expect((await connection.listFileServers(ADMIN)).invitations).toEqual([])
        memberships.set(ADMIN.userId, ADMIN)
        expect((await connection.listFileServers(ADMIN)).invitations).toHaveLength(1)
      })

      it('stops for good once an administrator withdraws it', async () => {
        const { code } = await connection.createConnectCode(ADMIN, { asLink: true })
        const [{ id }] = (await connection.listFileServers(ADMIN)).invitations
        expect((await refusalOf(connection.withdrawInvitation(ANNA, id))).status).toBe(403)
        expect((await invited(code)).status).toBe(200)
        await connection.withdrawInvitation({ ...ADMIN, featureFlags: [] }, id)
        expect((await invited(code)).status).toBe(401)
        expect(ledBack(await download(code))).toEqual(REFUSED)
        expect((await new FakeProgram(send).connect(code)).status).toBe(401)
        expect((await connection.listFileServers(ADMIN)).invitations).toEqual([])
        for (const gone of [id, 'x', code]) expect(await reasonOf(connection.withdrawInvitation(ADMIN, gone))).toBe('unknown_invitation')
      })

      it('is seen and withdrawn in its own office only, and no code of a download is', async () => {
        const other = sessionOf('user_other', { organizationId: `${ORG}_other`, permissions: ['org:settings:manage'] })
        await connection.createConnectCode(ADMIN, { asLink: true })
        const [{ id }] = (await connection.listFileServers(ADMIN)).invitations
        expect((await connection.listFileServers(other)).invitations).toEqual([])
        expect(await reasonOf(connection.withdrawInvitation(other, id))).toBe('unknown_invitation')
        await execute(sql`DELETE FROM file_server_codes`)
        await connection.createConnectCode(ADMIN)
        const [plain] = await execute<{ code_hash: string }>(sql`SELECT code_hash FROM file_server_codes`)
        expect(await reasonOf(connection.withdrawInvitation(ADMIN, plain.code_hash))).toBe('unknown_invitation')
        expect(await minutesLeft()).toEqual([60])
      })

      it('is on record when made, withdrawn and used, and whoever made it hears of the server', async () => {
        const { code } = await connection.createConnectCode(ADMIN, { asLink: true })
        const spare = await connection.createConnectCode(ADMIN, { asLink: true })
        const [, { id }] = (await connection.listFileServers(ADMIN)).invitations
        await connection.withdrawInvitation(ADMIN, id)
        const program = new FakeProgram(send)
        const [first, second] = [await program.connect(code), await program.connect(spare.code)]
        expect([first.status, second.status].toSorted()).toEqual([200, 401])
        expect(recordAuditEvent.mock.calls.map(([{ action }]) => action)).toEqual([
          'file_server.invitation_made',
          'file_server.invitation_made',
          'file_server.invitation_withdrawn',
          'file_server.connected',
        ])
        expect(recordAuditEvent.mock.calls[2][0]).toMatchObject({ actor: { userId: ADMIN.userId, email: ADMIN.email }, targetType: 'file_server_invitation', targetId: id })
        expect(recordAuditEvent.mock.calls[3][0]).toMatchObject({ metadata: { byLink: true } })
        expect(JSON.stringify(recordAuditEvent.mock.calls.map(([{ action, metadata }]) => [action, metadata]))).not.toContain(code.slice(0, 5))
        const notices = await execute(sql`SELECT recipient_user_id, type, payload->>'subject' AS server FROM inbox_items`)
        expect(notices).toEqual([{ recipient_user_id: ADMIN.userId, type: 'file_server.connected_by_link', server: 'SRV-BUERO' }])
      })

      it('counts with the guesses of whoever connects', async () => {
        limits.on = true
        const headers = { 'x-forwarded-for': '198.51.100.77', authorization: 'Bearer 7K3QD-M9XTB-4RWHZ-P2VCE' }
        const tried: number[] = []
        for (let guess = 0; guess < 8; guess += 1) tried.push((await send('GET', guess % 2 === 0 ? '/invitation' : '/connection', { headers })).status)
        expect([tried[0], tried.at(-1)]).toEqual([401, 429])
      })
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
      const gone = await program.leave()
      expect([gone.status, await gone.json()]).toEqual([401, expect.objectContaining({ code: 'FILE_SERVER_NOT_CONNECTED' })])
      const refused = await program.syncing()
      expect([refused.status, await refused.json()]).toEqual([401, expect.objectContaining({ code: 'FILE_SERVER_NOT_CONNECTED' })])
      const [away] = await service.linkedFolders(ANNA, projectId)
      expect(away).toMatchObject({ connected: false, awaySince: expect.any(String), signedOff: true })
      const inList = async () => (await connection.listFileServers(ADMIN)).servers.map(({ connected, signedOff, links }) => ({ connected, signedOff, links: links.length }))
      expect(await inList()).toEqual([{ connected: false, signedOff: true, links: 1 }])
      const again = new FakeProgram(send, 'SRV-NEU', program.machine)
      await again.connect((await connection.createConnectCode(ADMIN)).code)
      expect(await service.linkedFolders(ANNA, projectId)).toMatchObject([{ serverId, serverName: 'SRV-NEU', connected: true, awaySince: null, signedOff: false }])
      expect(await inList()).toEqual([{ connected: true, signedOff: false, links: 1 }])
    })

    it('lets a project made by mistake go only while nobody has anything in it, also what the administrator cannot see', async () => {
      const mayGo = () => withTenant({ organizationId: ORG, userId: ADMIN.userId }, async () => (await import('@/lib/projects/project-to-delete')).requireEmptyProject(ADMIN, projectId))
      await expect(mayGo()).resolves.toBeUndefined()
      await execute(sql`INSERT INTO conversations (id, organization_id, created_by, title, project_id, visibility) VALUES (${`s_mistake_${Date.now()}`}, ${ORG}, ${ANNA.userId}, 'Honorar', ${projectId}, 'private')`)
      expect(await reasonOf(mayGo())).toBe('project-not-empty')
    })

    describe('asking for a project’s folder', () => {
      const asked = async (session: AuthorizedSession, project = projectId) => withTenant({ organizationId: session.organizationId, userId: session.userId }, async () => (await import('./folder-request')).askForFolder(session, project))
      const state = async (session: AuthorizedSession) => withTenant({ organizationId: session.organizationId, userId: session.userId }, async () => (await import('./folder-request')).folderRequestOf(session, projectId))
      const told = () => execute<{ who: string; type: string; subject: string; by: string; open: boolean }>(sql`SELECT recipient_user_id AS who, type, payload->>'subject' AS subject, actor_user_id AS by, resolved_at IS NULL AS open FROM inbox_items ORDER BY created_at, recipient_user_id`)
      const waiting = async (session: AuthorizedSession) => withTenant({ organizationId: session.organizationId, userId: session.userId }, async () => (await (await import('./folder-request')).folderAskers(session, projectId)).length)
      const request = (open: boolean) => ({ who: ADMIN.userId, type: 'file_server.folder_requested', subject: 'Lindengasse 12', by: ANNA.userId, open })

      it('tells the administrators of the project once, and whoever asked when the folder is there', async () => {
        const { serverId } = await connected()
        expect(await state(ANNA)).toEqual({ asked: false, askedOf: ['Paula Berger'] })
        expect(await asked(ANNA)).toEqual({ asked: true, askedOf: ['Paula Berger'] })
        expect(await asked(BEN)).toEqual({ asked: true, askedOf: ['Paula Berger'] })
        expect(await state(BEN)).toEqual({ asked: true, askedOf: ['Paula Berger'] })
        expect(await told()).toEqual([request(true)])
        expect([await waiting(ADMIN), await waiting(BEN)], 'only who can link it learns who waits').toEqual([1, 0])
        await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
        expect(await told()).toEqual([request(false), { who: ANNA.userId, type: 'file_server.project_folder_linked', subject: 'Lindengasse 12', by: ADMIN.userId, open: true }])
        expect(await state(ANNA)).toBeNull()
      })

      it('asks nobody who may not open the project, and says so', async () => {
        await connected()
        access.strangers.add(ADMIN.userId)
        expect(await reasonOf(asked(ANNA))).toBe('nobody_to_ask')
        expect(await told()).toEqual([])
      })

      it('has nothing to ask for without a server, for who may link, or in a closed project', async () => {
        expect(await reasonOf(asked(ANNA))).toBe('nothing_to_ask')
        const { serverId } = await connected()
        expect(await state(ADMIN)).toBeNull()
        expect(await service.serverInProject(ADMIN, projectId)).toEqual({ folders: [], missing: 'may_link', mayLink: true })
        expect(await service.serverInProject(ANNA, projectId), 'a member learns that there is a server, and no name').toEqual({ folders: [], missing: 'may_ask', mayLink: false })
        access.closed = true
        expect(await state(ANNA)).toBeNull()
        expect(await service.serverInProject(ADMIN, projectId)).toMatchObject({ missing: null })
        access.closed = false
        await connection.disconnectFileServer(ADMIN, serverId)
        expect(await reasonOf(asked(ANNA))).toBe('nothing_to_ask')
      })

      it('is not for strangers to the project or another office', async () => {
        await connected()
        access.strangers.add(BEN.userId)
        expect((await refusalOf(asked(BEN))).status).toBe(404)
        expect(await told()).toEqual([])
      })
    })

    describe('what the inbox says of a server', () => {
      const notices = () =>
        execute<{ who: string; type: string; server: string; open: boolean }>(
          sql`SELECT recipient_user_id AS who, type, payload->>'subject' AS server, resolved_at IS NULL AS open FROM inbox_items ORDER BY recipient_user_id, created_at`
        )
      const awayFor = (hours: number) => execute(sql`UPDATE file_servers SET last_seen_at = now() - make_interval(hours => ${hours})`)
      const sweep = async () => (await import('./standing-notices')).sweepOutages(new Date())
      const told = (open: boolean) => ['user_admin', 'user_paul'].map((who) => ({ who, type: 'file_server.away', server: 'SRV-BUERO', open }))

      it('tells the administrators once that it has been away for a day, and takes it back when it answers', async () => {
        const { program } = await linked()
        await program.stop()
        await awayFor(23)
        await sweep()
        expect(await notices()).toEqual([])
        await awayFor(25)
        await sweep()
        await sweep()
        expect(await notices()).toEqual(told(true))
        const back = new FakeProgram(send)
        back.token = program.token
        await back.once()
        expect(await notices()).toEqual(told(false))
      })

      it('tells them sooner when somebody opens a project whose files lie there', async () => {
        const { program } = await linked()
        await program.stop()
        await awayFor(2)
        await service.linkedFolders(ANNA, projectId)
        await awayFor(4)
        await service.linkedFolders(ANNA, projectId)
        await service.linkedFolders(BEN, projectId)
        await vi.waitFor(async () => expect(await notices()).toEqual(told(true)))
        await sweep()
        expect(await notices()).toEqual(told(true))
      })

      it('says nothing of a server no project depends on, nor of one given up long ago', async () => {
        const { program } = await connected()
        await program.stop()
        await awayFor(25)
        await sweep()
        const { program: other } = await linked(program.machine)
        await other.stop()
        await awayFor(24 * 31)
        await sweep()
        await service.linkedFolders(ANNA, projectId)
        expect(await notices()).toEqual([])
      })

      it('says nothing of a server an administrator disconnected', async () => {
        const { serverId } = await linked()
        await connection.disconnectFileServer(ADMIN, serverId)
        await awayFor(25)
        await sweep()
        await service.linkedFolders(ANNA, projectId)
        expect(await notices()).toEqual([])
      })

      it('tells whoever connected it when it is read through, the first time only', async () => {
        const program = new FakeProgram(send)
        await program.connect((await connection.createConnectCode(ADMIN)).code)
        const readings = [
          { files: 0, read: 0, withoutText: 0, waiting: 0 },
          { files: 90, read: 40, withoutText: 2, waiting: 50 },
        ]
        for (const reading of readings) await program.once({ reading })
        expect(await notices()).toEqual([])
        for (const waiting of [0, 3, 0]) await program.once({ reading: { files: 90, read: 90 - waiting, withoutText: 2, waiting } })
        expect(await notices()).toEqual([{ who: ADMIN.userId, type: 'file_server.read_through', server: 'SRV-BUERO', open: true }])
      })
    })

    it('shows an administrator what the program said of the version it is offered, until it runs it or is away', async () => {
      latestVersion.mockResolvedValue('0.2.0')
      try {
        const program = new FakeProgram(send)
        await program.connect((await connection.createConnectCode(ADMIN)).code)
        const shown = async () => (await connection.listFileServers(ADMIN)).servers[0].update
        await program.once()
        expect(await shown()).toBeNull()
        const stuck = { version: '0.2.0', state: 'stuck', problem: 'update_failed', host: 'downloads.example.com' } as const
        await program.once({ update: stuck })
        expect(await shown()).toEqual(stuck)
        await execute(sql`UPDATE file_servers SET last_seen_at = now() - interval '1 hour'`)
        expect(await shown()).toBeNull()
        await program.once({ version: '0.2.0' })
        expect(await shown()).toMatchObject({ state: 'current', version: '0.2.0' })
      } finally {
        latestVersion.mockResolvedValue(null)
      }
    })

    it('knows a server by its machine: one of the same name takes nothing over, and each keeps its links', async () => {
      const { program, serverId } = await linked()
      await program.stop()
      await execute(sql`UPDATE file_servers SET last_seen_at = now() - interval '2 minutes'`)
      const other = new FakeProgram(send)
      other.folders = [{ name: 'Archiv', saves: false, problem: null }]
      await other.connect((await connection.createConnectCode(ADMIN)).code)
      const namesAndIds = async () => new Map((await connection.listFileServers(ADMIN)).servers.map(({ name, id }) => [name, id]))
      const before = await namesAndIds()
      expect([...before.keys()]).toEqual(['SRV-BUERO', 'SRV-BUERO (2)'])
      expect(before.get('SRV-BUERO')).toBe(serverId)
      const first = new FakeProgram(send)
      first.token = program.token
      expect((await first.syncing()).status).toBe(200)

      expect((await other.leave()).status).toBe(204)
      await other.connect((await connection.createConnectCode(ADMIN)).code)
      expect(await namesAndIds()).toEqual(before)
    })

    it('becomes the ended server of its name when its program was removed and set up again, with every linked folder', async () => {
      const { program, serverId } = await linked()
      expect((await program.leave()).status).toBe(204)
      const reinstalled = new FakeProgram(send)
      reinstalled.write(SECTION.replace('/server/2024_017 Lindengasse', LINDENGASSE), 'Schnitt A-A, Index D')
      await reinstalled.connect((await connection.createConnectCode(ADMIN)).code)
      reinstalled.start()
      programs.push(reinstalled)
      expect((await connection.listFileServers(ADMIN)).servers).toMatchObject([{ id: serverId, name: 'SRV-BUERO', connected: true, links: [{ folder: LINDENGASSE }] }])
      const relearned = () => execute<{ known: boolean }>(sql`SELECT folder_id IS NOT NULL AS known FROM file_server_links WHERE organization_id = ${ORG}`)
      expect(await relearned()).toEqual([{ known: false }])
      await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' })
      expect(await relearned()).toEqual([{ known: true }])
    })

    it('stops at the codes of one address, not at those of everybody', async () => {
      limits.on = true
      const connecting = (address: string, code: string) =>
        send('POST', '/connection', { headers: { 'x-forwarded-for': address }, body: JSON.stringify({ protocol: 1, code, machine: randomUUID(), name: 'SRV', platform: 'linux', version: '0.1.0', folders: [] }) })
      const wrong = await Promise.all(Array.from({ length: 40 }, (_, at) => connecting(`198.51.100.${at + 1}`, '7K3QD-M9XTB-4RWHZ-P2VCE')))
      expect(new Set(wrong.map(({ status }) => status))).toEqual(new Set([401]))
      expect((await connecting('203.0.113.9', (await connection.createConnectCode(ADMIN)).code)).status).toBe(200)
    })
  })

  describe('what was copied from a server', () => {
    it('is named to an administrator with who copied it and where it lay, and to nobody else', async () => {
      const { serverId } = await linked()
      expect(await connection.copiesOfServer(ADMIN, serverId)).toEqual({ copies: [], complete: true })
      const [{ documentId }] = await keep(ANNA, SECTION)
      const { copies } = await connection.copiesOfServer(ADMIN, serverId)
      expect(copies).toMatchObject([{ documentId, name: 'S-101_D.pdf', projectId, projectName: 'Lindengasse 12', path: `${LINDENGASSE}/Pläne/S-101_D.pdf`, copiedBy: 'Anna Huber' }])
      expect((await refusalOf(connection.copiesOfServer(ANNA, serverId))).status).toBe(403)
      expect((await connection.listFileServers(ADMIN)).servers[0].connectedBy).toBe('Paula Berger')
    })

    describe('after it was disconnected', () => {
      const inBin = async (documentId: string, back = false) => {
        const { moveDocumentToBin, restoreDocumentFromBin } = await import('@/lib/projects/document-bin')
        return withTenant({ organizationId: ORG, userId: ADMIN.userId }, () => back ? restoreDocumentFromBin(ADMIN, documentId).then(() => undefined) : moveDocumentToBin(ADMIN, documentId).then(() => undefined))
      }
      const toDelete = async (serverId: string) => (await connection.copiesOfServer(ADMIN, serverId)).toDelete
      const marked = (documentId: string) =>
        execute(sql`INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by)
          VALUES (${ORG}, ${documentId}, 1, 1, 'point', 0.5, 0.5, 'hint', 'Fluchtweg prüfen', 'person', 'open', ${ANNA.userId})`)

      it('says how many copies of which project can go together, deletes none by itself, and has them again after a restore', async () => {
        const { serverId } = await linked()
        const kept = await keep(ANNA, SECTION, '/server/2024_017 Lindengasse/Pläne/S-101_C.pdf')
        await allChecked()
        expect(await toDelete(serverId), 'a server that works').toBeUndefined()
        await connection.disconnectFileServer(ADMIN, serverId)
        const ids = kept.map(({ documentId }) => documentId!).toSorted()
        const all = async () => (await toDelete(serverId))?.projects.flatMap(({ documentIds }) => documentIds).toSorted()
        expect(await toDelete(serverId)).toMatchObject({ projects: [{ projectId, projectName: 'Lindengasse 12' }], stay: 0 })
        expect(await all()).toEqual(ids)
        expect(await documentsNow()).toHaveLength(2)

        await inBin(ids[0])
        expect(await all()).toEqual([ids[1]])
        await inBin(ids[0], true)
        expect(await all()).toEqual(ids)
      })

      it('leaves what somebody worked on, and what was in the project before', async () => {
        const own = await uploaded('Baubeschreibung.pdf', 'Holzfenster, dreifach verglast')
        const { serverId } = await linked(undefined, (program) => program.write(`${LINDENGASSE}/Baubeschreibung.pdf`, 'Holzfenster, dreifach verglast'))
        const files = await keep(ANNA, '/server/2024_017 Lindengasse/Baubeschreibung.pdf', SECTION, '/server/2024_017 Lindengasse/Pläne/S-101_C.pdf')
        expect(files[0], 'the file of the project itself').toMatchObject({ status: 'already_there', documentId: own })
        const [, section, older] = files.map(({ documentId }) => documentId!)
        await allChecked()
        await connection.disconnectFileServer(ADMIN, serverId)
        const goes = async () => (await toDelete(serverId))?.projects.flatMap(({ documentIds }) => documentIds) ?? []
        expect((await goes()).toSorted()).toEqual([section, older].toSorted())

        await marked(section)
        expect(await goes()).toEqual([older])
        expect((await connection.copiesOfServer(ADMIN, serverId)).copies.filter(({ stays }) => stays).map(({ documentId }) => documentId).toSorted()).toEqual([own, section].toSorted())

        await uploaded('S-101_C.pdf', 'Schnitt A-A, Index C, von Hand geändert', { onConflict: { replaces: older }, folderId: await folderOf(older) })
        await allChecked()
        expect(await toDelete(serverId)).toEqual({ projects: [], stay: 3 })
      })

      it('leaves what a legal hold covers, and what this administrator may not write', async () => {
        const { serverId } = await linked()
        const [{ documentId }] = await keep(ANNA, SECTION)
        await allChecked()
        await connection.disconnectFileServer(ADMIN, serverId)
        await execute(sql`INSERT INTO legal_holds (organization_id, entity_type, entity_id, reason, created_by) VALUES (${ORG}, 'document', ${documentId}, 'Streitfall', ${ADMIN.userId})`)
        expect(await toDelete(serverId)).toEqual({ projects: [], stay: 1 })
        await execute(sql`UPDATE legal_holds SET released_at = now()`)
        expect(await toDelete(serverId)).toMatchObject({ projects: [{ documentIds: [documentId] }], stay: 0 })
        access.strangers.add(ADMIN.userId)
        expect((await toDelete(serverId))?.projects).toEqual([])
      })
    })
  })

  describe('linking', () => {
    it('shows the folders with their likely project and what they are linked to', async () => {
      const { program, serverId } = await connected()
      program.write('Projekte/2019_004 Seestadt/a.pdf', 'x')
      expect(await connection.browseForLinking(ADMIN, serverId)).toMatchObject({ path: '', folders: [{ folder: 'Projekte' }], files: [], complete: true })
      expect(await connection.browseForLinking(ADMIN, serverId, LINDENGASSE)).toMatchObject({ files: ['Protokoll 14.pdf'] })
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      const { folders } = await connection.browseForLinking(ADMIN, serverId, 'Projekte')
      expect(folders).toMatchObject([
        { folder: LINDENGASSE, name: '2024_017 Lindengasse', files: 3, linkedTo: [{ projectId }], likely: [{ projectId, projectName: 'Lindengasse 12' }] },
        { folder: 'Projekte/2019_004 Seestadt', linkedTo: [], likely: [] },
      ])
      const list = async (unopened: string[]) => {
        program.before = async ({ name }) => (name === 'list' ? { outcome: 'completed', result: { entries: [{ path: '2024_017 Lindengasse', kind: 'folder' }], total: 1, complete: false, unopened } } : undefined)
        return connection.browseForLinking(ADMIN, serverId, 'Projekte')
      }
      expect(await list(['2024_017 Lindengasse/Verknüpfung', '2024_017 Lindengasse'])).toMatchObject({ missing: [], complete: true })
      expect(await list(['Personal'])).toMatchObject({ missing: ['Personal'], complete: true })
    })

    it('lists the projects that lie in years and archives, without opening one after the other', async () => {
      const { program, serverId } = await connected()
      const old = await newProject('2019-004 Seestadt')
      for (const path of ['2024/021 Kogler', '2024/022 Zubau', 'Archiv/2019/004 Seestadt', 'Archiv/2018/011 Haslau', 'Vorlagen/Briefe']) program.write(`Projekte/${path}/a.pdf`, 'x')
      const { folders } = await connection.browseForLinking(ADMIN, serverId, 'Projekte')
      expect(folders.map(({ folder, holds }) => [folder.slice('Projekte/'.length), holds])).toEqual([
        ['2024_017 Lindengasse', null],
        ['2024', 2],
        ['2024/021 Kogler', null],
        ['2024/022 Zubau', null],
        ['Archiv', 2],
        ['Archiv/2019', 1],
        ['Archiv/2019/004 Seestadt', null],
        ['Archiv/2018', 1],
        ['Archiv/2018/011 Haslau', null],
        ['Vorlagen', null],
      ])
      expect(folders.find(({ name }) => name === '004 Seestadt')?.likely).toMatchObject([{ projectId: old, because: 'number' }])
      program.answered.length = 0
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/2024', confirmed: true })
      expect((await connection.browseForLinking(ADMIN, serverId, 'Projekte')).folders.map(({ name }) => name), 'what is linked as a whole stands as it is').not.toContain('021 Kogler')
    })

    it('opens a folder that holds many projects only after a yes that knows what is opened', async () => {
      const program = new FakeProgram(send)
      programs.push(program)
      program.folders = [{ name: 'Büro', saves: true, problem: null }]
      for (const path of ['Projekte/2024-07 Lindengasse 12', 'Projekte/2025-02 Schulzubau', 'Projekte/2023-11 Dachausbau', 'Projekte/_Archiv/2019-01 Altbau', 'Vorlagen/Briefe']) program.write(`Büro/${path}/a.pdf`, 'x')
      await program.connect((await connection.createConnectCode(ADMIN)).code)
      program.start()
      const [{ id: serverId }] = (await connection.listFileServers(ADMIN)).servers
      const { folders } = await connection.browseForLinking(ADMIN, serverId, 'Büro')
      expect(folders.filter(({ holds }) => holds !== null).map(({ folder, holds, likely }) => [folder, holds, likely])).toEqual([['Büro/Projekte', 4, []]])
      expect(folders.map(({ folder }) => folder)).toContain('Büro/Projekte/2024-07 Lindengasse 12')

      for (const folder of ['Büro', 'Büro/Projekte']) {
        const refusal = await refusalOf(connection.linkFolder(ADMIN, projectId, { serverId, folder }))
        expect(refusal).toMatchObject({ status: 409, details: { reason: 'holds_projects', folder } })
        expect((refusal.details as { names: string[] }).names).toContain('2024-07 Lindengasse 12')
        const { linked: made, failed } = await connection.linkFolders(ADMIN, serverId, [{ projectId, folder }], REQUEST())
        expect({ made, failed }).toMatchObject({ made: [], failed: [{ projectId, folder, reason: 'holds_projects', held: { folders: folder === 'Büro' ? 5 : 4 } }] })
      }
      expect(await service.linkedFolders(ADMIN, projectId)).toEqual([])

      expect(await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Büro/Projekte/2024-07 Lindengasse 12' })).toHaveLength(1)
      for (const year of ['2024', '2025']) program.write(`Büro/Projekte/2024-07 Lindengasse 12/10_Korrespondenz/${year}/a.eml`, 'x')
      expect(await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Büro/Projekte/2024-07 Lindengasse 12/10_Korrespondenz' }), 'years inside one project').toHaveLength(2)
      expect((await connection.linkFolders(ADMIN, serverId, [{ projectId, folder: 'Büro/Vorlagen' }], REQUEST())).failed).toEqual([])
      expect((await connection.linkFolders(ADMIN, serverId, [{ projectId, folder: 'Büro/Projekte', confirmed: true }], REQUEST())).linked).toEqual([{ projectId, folder: 'Büro/Projekte' }])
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

    it('knows no server by anything but its id', async () => {
      expect(await reasonOf(connection.browseForLinking(ADMIN, 'SRV-BUERO'))).toBe('unknown_server')
      expect(await reasonOf(connection.linkFolders(ADMIN, 'SRV-BUERO', [{ projectId, folder: LINDENGASSE }], REQUEST()))).toBe('unknown_server')
      expect(await reasonOf(connection.disconnectFileServer(ADMIN, 'SRV-BUERO'))).toBe('unknown_server')
      expect(await reasonOf(connection.removeFileServer(ADMIN, 'SRV-BUERO'))).toBe('unknown_server')
    })

    it('links many at once with one question for the folders that lie side by side, and says of each other why not', async () => {
      const { program, serverId } = await connected()
      program.write('Projekte/2019_004 Seestadt/a.pdf', 'x')
      const lake = await newProject('Seestadt')
      const [here, there] = [{ projectId, folder: LINDENGASSE }, { projectId: lake, folder: 'Projekte/2019_004 Seestadt' }]
      const gone = { projectId, folder: 'Projekte/Weg' }
      const private_ = { projectId, folder: 'Buchhaltung/2026' }
      const foreign = { projectId: await newProject('Fremd', `${ORG}_other`), folder: LINDENGASSE }
      expect((await refusalOf(connection.linkFolders(ANNA, serverId, [here], REQUEST()))).status).toBe(403)
      program.answered.length = 0
      const { linked: made, failed } = await connection.linkFolders(ADMIN, serverId, [here, gone, there, private_, foreign], REQUEST())
      expect(made).toEqual([here, there])
      expect(new Map(failed.map(({ folder, projectId: id, reason }) => [`${id} ${folder}`, reason]))).toEqual(
        new Map([
          [`${projectId} Projekte/Weg`, 'folder_gone'],
          [`${projectId} Buchhaltung/2026`, 'folder_not_shared'],
          [`${foreign.projectId} ${LINDENGASSE}`, 'unknown_project'],
        ])
      )
      expect(program.answered).toHaveLength(1)
      expect((await connection.linkFolders(ADMIN, serverId, [here], REQUEST())).linked).toEqual([here])
      expect(await service.linkedFolders(ANNA, projectId)).toHaveLength(1)
      expect(await service.linkedFolders(ADMIN, lake)).toHaveLength(1)
    })

    it('gives two folders of one name two names', async () => {
      const { program, serverId } = await linked()
      program.write('Projekte/Alt/2024_017 Lindengasse/Alt.pdf', 'alt')
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/Alt/2024_017 Lindengasse' })
      expect((await service.linkedFolders(ANNA, projectId)).map(({ path }) => path)).toEqual(['/server/2024_017 Lindengasse', '/server/2024_017 Lindengasse (2)'])
      const second = () => service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse (2)' })
      expect(await second()).toMatchObject({ entries: [{ path: '/server/2024_017 Lindengasse (2)/Alt.pdf' }] })
      await connection.unlinkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      expect(await second()).toMatchObject({ entries: [{ path: '/server/2024_017 Lindengasse (2)/Alt.pdf' }] })
      expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))).toBe('unknown_path')
      const told = recordAuditEvent.mock.calls.map(([{ action, metadata }]) => [action, metadata?.folder]).filter(([action]) => String(action).startsWith('file_server.folder'))
      expect(told).toEqual([
        ['file_server.folder_linked', LINDENGASSE],
        ['file_server.folder_linked', 'Projekte/Alt/2024_017 Lindengasse'],
        ['file_server.folder_unlinked', LINDENGASSE],
      ])
    })

    it('takes names as the server writes them, with a backslash or a space at the end', async () => {
      const program = new FakeProgram(send)
      programs.push(program)
      program.write('Projekte/Haus 7 /Plan 1\\2.pdf', 'Grundriss')
      await program.connect((await connection.createConnectCode(ADMIN)).code, { platform: 'linux' })
      program.start()
      const [{ id: serverId }] = (await connection.listFileServers(ADMIN)).servers
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/Haus 7 ' })
      const { entries } = (await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/Haus 7 ' })) as { entries: { path: string }[] }
      expect(entries.map(({ path }) => path)).toEqual(['/server/Haus 7 /Plan 1\\2.pdf'])
      expect(await service.browseServer(ANNA, projectId, { how: 'read', path: entries[0].path })).toMatchObject({ files: [{ text: [{ text: 'Grundriss' }] }] })
    })

    it('ends its access and waiting calls when an administrator disconnects it, and its folders are back when it is', async () => {
      const { program, serverId } = await linked()
      program.before = () => new Promise(() => undefined)
      const asked = reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      await vi.waitFor(async () => expect(await waitingCalls()).toBe(1))
      expect((await refusalOf(connection.disconnectFileServer(ANNA, serverId))).status).toBe(403)
      await connection.disconnectFileServer(ADMIN, serverId)
      expect(await asked).toBe('server_away')
      expect((await program.syncing()).status).toBe(401)
      await connection.disconnectFileServer(ADMIN, serverId)
      expect(await service.linkedFolders(ANNA, projectId)).toMatchObject([{ connected: false, folder: LINDENGASSE }])
      expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))).toBe('server_away')
      expect((await connection.listFileServers(ADMIN)).servers).toMatchObject([{ signedOff: true, links: [{ folder: LINDENGASSE }] }])
      programs.length = 0
      const again = new FakeProgram(send, 'SRV-BUERO', program.machine)
      await again.connect((await connection.createConnectCode(ADMIN)).code)
      expect(await service.linkedFolders(ANNA, projectId)).toMatchObject([{ serverId, connected: true, folder: LINDENGASSE }])
    })

    it('goes with its links, waiting calls and access when an administrator removes it', async () => {
      const { program, serverId } = await linked()
      program.before = () => new Promise(() => undefined)
      const asked = reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      await vi.waitFor(async () => expect(await waitingCalls()).toBe(1))
      await connection.removeFileServer(ADMIN, serverId)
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
        partly_read: { count: 1, paths: ['/server/2024_017 Lindengasse/Plansatz.pdf'] },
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
      await execute(sql`INSERT INTO file_server_calls (server_id, organization_id, asked_by, question_id, tool, arguments, deadline_at) SELECT ${serverId}, ${ORG}, 'x', gen_random_uuid(), 'list', '{}', now() + interval '1 minute' FROM generate_series(1, 30)`)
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

    it('gives a question once more that never arrived, and says so when it is lost twice', async () => {
      const { program } = await linked()
      await program.stop()
      const asked = refusalOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      const again = new FakeProgram(send)
      again.token = program.token
      const [call] = await vi.waitFor(async () => {
        const { calls: given } = await again.once()
        expect(given).toHaveLength(1)
        return given
      })
      await givenASecondAgo()
      expect((await again.once({ workingOn: [call.id] })).calls).toEqual([])
      expect((await again.once()).calls).toEqual([call])
      await givenASecondAgo()
      expect((await again.once()).calls).toEqual([])
      expect((await asked).message).toContain('lost twice')
    })

    it('says that the server is away', async () => {
      const { program, serverId } = await linked()
      await program.stop()
      await execute(sql`UPDATE file_servers SET last_seen_at = now() - interval '2 minutes' WHERE id = ${serverId}`)
      const away = await refusalOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))
      expect(away.details).toMatchObject({ reason: 'server_away', server: 'SRV-BUERO', since: expect.any(String) })
    })

    describe('over every project at once', () => {
      const SEESTADT = 'Projekte/2019_004 Seestadt'
      async function twoProjects() {
        const server = await linked(undefined, (program) => program.write(`${SEESTADT}/S-101_alt.pdf`, 'Seestadt', '2019-05-02T08:00:00.000Z'))
        const seestadt = await newProject('Seestadt J7')
        await connection.linkFolder(ADMIN, seestadt, { serverId: server.serverId, folder: SEESTADT })
        await newProject('Ohne Ordner')
        return { ...server, seestadt }
      }
      const search = (session: AuthorizedSession, text: string, over: object = {}) => service.searchOfficeServer(session, { text, limit: 50, ...over })

      it('finds files by name with the project each lies in, the newest first, and keeps nothing of them', async () => {
        const { seestadt } = await twoProjects()
        const found = await search(ANNA, 's-101')
        expect(found).toMatchObject({ projects: 2, total: 3, unsearched: [] })
        expect(found.hits.map(({ projectId: at, path }) => [at, path])).toEqual([
          [projectId, SECTION],
          [projectId, '/server/2024_017 Lindengasse/Pläne/S-101_C.pdf'],
          [seestadt, '/server/2019_004 Seestadt/S-101_alt.pdf'],
        ])
        expect(await search(ANNA, 's-101', { limit: 1 })).toMatchObject({ total: 3, hits: [{ path: SECTION }] })
        expect(await search(ANNA, 's-101', { projectIds: [seestadt] })).toMatchObject({ projects: 1, total: 1 })
        expect(await execute(sql`SELECT * FROM file_server_answers`)).toEqual([])
      })

      it('takes a word for the project where the project is called so', async () => {
        await twoProjects()
        expect((await search(ANNA, 'Seestadt S-101')).hits.map(({ path }) => path)).toEqual(['/server/2019_004 Seestadt/S-101_alt.pdf'])
      })

      it('asks for nothing of a project the person may not open, and nothing of one open only because it is closed', async () => {
        const { program, seestadt } = await twoProjects()
        access.unseen.add(projectId)
        expect((await search(ANNA, 's-101')).hits.map((hit) => hit.projectId)).toEqual([seestadt])
        expect(await search(ANNA, 's-101', { projectIds: [projectId] })).toEqual({ projects: 0, hits: [], total: 0, unsearched: [] })
        await execute(sql`UPDATE projects SET status = 'closed', closed_outcome = 'completed', started_on = '2024-01-01', ended_on = '2026-01-01', closed_at = now(), closed_by = 'user_admin' WHERE id = ${seestadt}`)
        access.closed = true
        expect(await search(ANNA, 's-101')).toEqual({ projects: 0, hits: [], total: 0, unsearched: [] })
        const searched = program.answered.filter(({ arguments: asked }) => 'name_contains' in asked).map(({ arguments: { folder } }) => folder)
        expect(new Set(searched)).toEqual(new Set([SEESTADT]))
      })

      it('names the projects whose server is away, never as if nothing were there', async () => {
        const { program, serverId } = await twoProjects()
        await program.stop()
        await execute(sql`UPDATE file_servers SET last_seen_at = now() - interval '2 minutes' WHERE id = ${serverId}`)
        const { hits, unsearched } = await search(ANNA, 's-101')
        expect(hits).toEqual([])
        expect(unsearched.map(({ projectName, because }) => [projectName, because]).toSorted()).toEqual([['Lindengasse 12', 'away'], ['Seestadt J7', 'away']])
      })
    })

    const asking = (serverId: string, person: string, questions: number, callsEach = 1) =>
      execute(sql`
        INSERT INTO file_server_calls (server_id, organization_id, asked_by, question_id, tool, arguments, deadline_at)
        SELECT ${serverId}, ${ORG}, ${person}, question.id, 'list', '{}', now() + interval '1 minute'
        FROM (SELECT gen_random_uuid() AS id FROM generate_series(1, ${questions})) AS question, generate_series(1, ${callsEach})`)

    it('has people take turns: whoever asks much holds two places while others wait', async () => {
      const { program, serverId } = await linked()
      await program.stop()
      const again = new FakeProgram(send)
      again.token = program.token
      await asking(serverId, 'much', 10)
      await asking(serverId, 'little', 1)
      const first = (await again.once({ free: 8 })).calls.map(({ id }) => id)
      const running = () => execute<{ asked_by: string; count: number }>(sql`SELECT asked_by, count(*)::int AS count FROM file_server_calls WHERE status = 'running' GROUP BY asked_by ORDER BY asked_by`)
      expect(await running()).toEqual([{ asked_by: 'little', count: 1 }, { asked_by: 'much', count: 2 }])
      const next = (await again.once({ free: 5, workingOn: first })).calls.map(({ id }) => id)
      expect(next).toHaveLength(5)
      await asking(serverId, 'little', 3)
      expect((await again.once({ free: 1, workingOn: [...first, ...next] })).calls).toHaveLength(1)
      expect(await running()).toEqual([{ asked_by: 'little', count: 2 }, { asked_by: 'much', count: 7 }])
    })

    it('counts the questions a person has waiting, not the folders each one goes to', async () => {
      const { program, serverId } = await linked()
      await program.stop()
      await asking(serverId, ANNA.userId, 50, 3)
      const giveUp = new AbortController()
      const asked = refusalOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }, giveUp.signal))
      await vi.waitFor(async () => expect(await waitingCalls()).toBe(151))
      giveUp.abort()
      expect((await asked).message).toContain('Nobody waited')
      await asking(serverId, ANNA.userId, 50)
      expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))).toBe('busy')
    })

    it('takes a question back when nobody waits for it any more, with the file it brought', async () => {
      const { program } = await linked()
      const giveUp = new AbortController()
      const sentBefore = program.sentAs
      const takenBack = Promise.withResolvers<void>()
      program.before = async (call) => {
        const outcome = await program.outcomeOf(call)
        giveUp.abort()
        await takenBack.promise
        return outcome
      }
      expect(program.sentAs).toBe(sentBefore)
      await refusalOf(service.stageServerFile(ANNA, projectId, SECTION, giveUp.signal))
      expect(await waitingCalls()).toBe(0)
      takenBack.resolve()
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

    describe('a linked folder somebody renamed or moved', () => {
      const RENAMED = 'Projekte/2024_017 Lindengasse 12 fertig'
      const links = () => execute<{ project_id: string; folder: string; name: string; missing: boolean }>(sql`SELECT project_id, folder, name, missing_since IS NOT NULL AS missing FROM file_server_links WHERE organization_id = ${ORG} ORDER BY linked_at`)
      const namesIn = async (path: string) => ((await service.browseServer(ANNA, projectId, { how: 'list', path })) as { entries: { path: string }[] }).entries.map((entry) => entry.path)

      it('is followed for every project, at the address it had, and what was copied from it still knows its file', async () => {
        const { program, serverId } = await linked()
        const other = await newProject('Lindengasse Umbau')
        await connection.linkFolder(ADMIN, other, { serverId, folder: LINDENGASSE })
        await keep(ANNA, SECTION)
        program.rename(LINDENGASSE, RENAMED)
        recordAuditEvent.mockClear()
        expect(await namesIn('/server/2024_017 Lindengasse')).toContain('/server/2024_017 Lindengasse/Pläne')
        expect((await links()).map(({ folder, name }) => ({ folder, name }))).toEqual([{ folder: RENAMED, name: '2024_017 Lindengasse' }, { folder: RENAMED, name: '2024_017 Lindengasse' }])
        expect(recordAuditEvent.mock.calls.map(([event]) => event)).toEqual([projectId, other].map((targetId) => expect.objectContaining({ action: 'file_server.folder_followed', targetId, metadata: { from: LINDENGASSE, folder: RENAMED } })))
        const { entries } = (await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })) as { entries: { path: string; in_project?: InProject }[] }
        expect(entries.find(({ path }) => path === SECTION)?.in_project).toMatchObject({ newer: false })
        expect((await keep(ANNA, SECTION)).map(({ status }) => status)).toEqual(['already_there'])
      })

      it.each([
        ['opened', () => service.readServerFile(ANNA, projectId, SECTION).then(({ stream }) => new Response(stream).text())],
        ['copied', () => keep(ANNA, SECTION)],
        ['read', () => service.browseServer(ANNA, projectId, { how: 'read', paths: [SECTION] })],
        ['searched', () => service.browseServer(ANNA, projectId, { how: 'grep', path: '/server/', pattern: 'T04' })],
      ])('is followed into another shared folder when a file in it is %s', async (_, use) => {
        const { program } = await linked()
        program.folders = [...program.folders, { name: 'Archiv', saves: false, problem: null }]
        await program.once({ free: 0 })
        program.rename(LINDENGASSE, 'Archiv/2024/2024_017 Lindengasse')
        await use()
        expect(await links()).toMatchObject([{ folder: 'Archiv/2024/2024_017 Lindengasse', missing: false }])
      })

      it('gives every file of a copy at the first go', async () => {
        const { program } = await linked()
        const paths = ['A', 'B', 'C', 'D', 'E'].map((name) => `Pläne/Umbenannt/${name}.pdf`)
        for (const path of paths) program.write(`${LINDENGASSE}/${path}`, path)
        program.rename(LINDENGASSE, RENAMED)
        const all = paths.map((path) => `/server/2024_017 Lindengasse/${path}`)
        const copied = await keep(ANNA, ...all)
        expect(copied.map(({ status }) => status)).toEqual(all.map(() => 'kept'))
        expect((await keep(ANNA, ...all)).map(({ status, documentId }) => ({ status, documentId }))).toEqual(copied.map(({ documentId }) => ({ status: 'already_there', documentId })))
      })

      it('is followed right after somebody asked for a file that is not in it', async () => {
        const { program } = await linked()
        expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Gibt es nicht' }))).toBe('not_found')
        program.rename(LINDENGASSE, RENAMED)
        expect(await namesIn('/server/2024_017 Lindengasse')).toContain('/server/2024_017 Lindengasse/Pläne')
      })

      it('is not taken for another one: a new folder of a similar name is offered to nobody', async () => {
        const { program, serverId } = await linked()
        program.disk.clear()
        program.write(`${RENAMED}/Geheim.pdf`, 'nicht für dieses Projekt')
        const folder = () => service.linkedFolders(ANNA, projectId).then(([one]) => one)
        expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))).toBe('folder_gone')
        expect(await folder()).toMatchObject({ folder: LINDENGASSE, problem: 'missing' })
        expect((await connection.listFileServers(ADMIN)).servers[0].links).toMatchObject([{ folder: LINDENGASSE, missing: true }])
        await refusalOf(connection.linkFolder(ANNA, projectId, { serverId, folder: RENAMED, replaces: LINDENGASSE }))
        await connection.linkFolder(ADMIN, projectId, { serverId, folder: RENAMED, replaces: LINDENGASSE })
        expect(await links()).toMatchObject([{ folder: RENAMED, name: '2024_017 Lindengasse', missing: false }])
        expect(await namesIn('/server/2024_017 Lindengasse')).toEqual(['/server/2024_017 Lindengasse/Geheim.pdf'])
      })

      it('is known again by itself once it is back, and a program from before ids only says that it is gone', async () => {
        const { program } = await linked(undefined, (one) => void (one.knowsFolders = false))
        program.rename(LINDENGASSE, RENAMED)
        expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' }))).toBe('folder_gone')
        expect(await links()).toMatchObject([{ folder: LINDENGASSE, missing: true }])
        program.rename(RENAMED, LINDENGASSE)
        await namesIn('/server/2024_017 Lindengasse')
        expect(await links()).toMatchObject([{ folder: LINDENGASSE, missing: false }])
      })

      it('says nothing about ids to whoever lists it', async () => {
        await linked()
        await execute(sql`UPDATE file_server_links SET folder_id = NULL WHERE organization_id = ${ORG}`)
        const answer = await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' })
        expect(JSON.stringify(answer)).not.toContain('"id"')
        expect(await execute(sql`SELECT folder_id IS NOT NULL AS known FROM file_server_links WHERE organization_id = ${ORG}`)).toEqual([{ known: true }])
      })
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

  describe('the access log', () => {
    const logged = () =>
      execute(sql`SELECT user_id, kind, scope, document_id, document_name, server_name, server_path FROM document_access_log WHERE project_id = ${projectId} ORDER BY occurred_at, server_path`)
    const row = (kind: string, name: string) => ({
      user_id: ANNA.userId,
      kind,
      scope: 'project',
      document_id: null,
      document_name: name.slice(name.lastIndexOf('/') + 1),
      server_name: 'SRV-BUERO',
      server_path: `${LINDENGASSE}/${name}`,
    })

    it('names who read, opened, downloaded and kept which file, and nothing for a look around', async () => {
      await linked()
      await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse' })
      await service.browseServer(ANNA, projectId, { how: 'grep', path: '/server/', pattern: 'T04' })
      expect(await logged()).toEqual([])
      await service.browseServer(ANNA, projectId, { how: 'read', paths: [SECTION, '/server/2024_017 Lindengasse/Protokoll 14.pdf', '/server/2024_017 Lindengasse/weg.pdf'] })
      await service.stageServerFile(ANNA, projectId, SECTION)
      await new Response((await service.readServerFile(ANNA, projectId, SECTION)).stream).text()
      await new Response((await service.readServerFile(ANNA, projectId, SECTION, undefined, 'pdf')).stream).text()
      await keep(ANNA, SECTION)
      expect(await logged()).toEqual([row('text', 'Pläne/S-101_D.pdf'), row('text', 'Protokoll 14.pdf'), row('text', 'Pläne/S-101_D.pdf'), row('download', 'Pläne/S-101_D.pdf'), row('pdf', 'Pläne/S-101_D.pdf'), row('copy', 'Pläne/S-101_D.pdf')])
      const { listAccessLog } = await import('@/lib/download-log/repository')
      expect(await listAccessLog({ organizationId: ORG, userId: ANNA.userId, documentName: 'Protokoll 14' }, null, 5)).toMatchObject([{ documentId: null, serverName: 'SRV-BUERO', serverPath: `${LINDENGASSE}/Protokoll 14.pdf`, projectName: 'Lindengasse 12' }])
    })

    it('does not say that a file was read for an answer when a person opened it, or a page showed how it begins', async () => {
      await linked()
      const read = { how: 'read' as const, path: SECTION }
      await service.browseServer(ANNA, projectId, read, undefined, undefined, 'person')
      await service.browseServer(ANNA, projectId, read, undefined, undefined, 'page')
      expect(await logged()).toEqual([row('pdf', 'Pläne/S-101_D.pdf'), row('beginning', 'Pläne/S-101_D.pdf')])
    })

    it('shows only files of the server when asked for those', async () => {
      await linked()
      await service.browseServer(ANNA, projectId, { how: 'read', path: SECTION })
      await execute(sql`INSERT INTO document_access_log (organization_id, user_id, kind, scope, project_id, document_id, document_name) VALUES (${ORG}, ${ANNA.userId}, 'download', 'project', ${projectId}, gen_random_uuid(), 'Vertrag.pdf')`)
      const { listAccessLog } = await import('@/lib/download-log/repository')
      const paths = async (more: { onServer?: true }) => (await listAccessLog({ organizationId: ORG, userId: ANNA.userId, ...more }, null, 50)).map(({ serverPath }) => serverPath)
      expect(await paths({})).toContain(null)
      expect(await paths({ onServer: true })).toContain(`${LINDENGASSE}/Pläne/S-101_D.pdf`)
      expect(await paths({ onServer: true })).not.toContain(null)
    })

    it('names the files whose lines a search quotes', async () => {
      await linked()
      await service.browseServer(ANNA, projectId, { how: 'grep', path: '/server/', pattern: 'T04', output_mode: 'content' })
      expect(await logged()).toEqual([row('text', 'Protokoll 14.pdf')])
    })

    it('names no file the server says nothing of, and none it names outside the folder', async () => {
      const { program } = await linked()
      const [quoted, elsewhere, silent] = ['Protokoll 14.pdf', '../2023_001 Fremdes Haus/Honorar.pdf', 'Scan 1972.pdf']
      const file = (path: string, lines: object[]) => ({ path, size: 1, modified: '2026-11-20T08:00:00.000Z', lines })
      const words = [{ page: 1, text: 'T04' }]
      program.before = async () => ({ outcome: 'completed', result: { files: [file(quoted, words), file(elsewhere, words), file(silent, [])], total: 3, complete: true, searched: 3 } })
      const { files } = (await service.browseServer(ANNA, projectId, { how: 'grep', path: '/server/', pattern: 'T04', output_mode: 'content' })) as { files: { path: string }[] }
      expect(files.map(({ path }) => path)).toEqual(['/server/2024_017 Lindengasse/Protokoll 14.pdf', '/server/2024_017 Lindengasse/Scan 1972.pdf'])
      expect(await logged()).toEqual([row('text', quoted)])
    })

    it('names what had already arrived when nobody waited for it any more', async () => {
      const { program } = await linked()
      const giveUp = new AbortController()
      let arrived = false
      program.before = async (call) => {
        const outcome = await program.outcomeOf(call)
        arrived = (await program.deliver(call.id, outcome)).ok
        giveUp.abort()
        return outcome
      }
      await service.browseServer(ANNA, projectId, { how: 'read', path: SECTION }, giveUp.signal).catch(() => undefined)
      expect(arrived).toBe(true)
      expect(await logged()).toEqual([row('text', 'Pläne/S-101_D.pdf')])
    })

    it('comes first: nothing leaves when it cannot be written', async () => {
      await linked()
      const log = await import('@/lib/download-log/repository')
      const failing = vi.spyOn(log, 'insertAccessLogEntries').mockRejectedValue(new Error('no database'))
      try {
        expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'read', path: SECTION }))).toBe('download-log-unavailable')
        expect(await reasonOf(service.browseServer(ANNA, projectId, { how: 'grep', path: '/server/', pattern: 'T04', output_mode: 'content' }))).toBe('download-log-unavailable')
        expect(await reasonOf(service.readServerFile(ANNA, projectId, SECTION))).toBe('download-log-unavailable')
        expect(await reasonOf(service.stageServerFile(ANNA, projectId, SECTION))).toBe('download-log-unavailable')
        expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'failed' }])
        expect(stored.staged()).toBe(0)
        expect(await documentsNow()).toEqual([])
      } finally {
        failing.mockRestore()
      }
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
      const { program, serverId } = await linked()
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
      const origin = async () => (await withTenant({ organizationId: ORG, userId: ANNA.userId }, () => serverOriginOf(ANNA, { id: documentId!, projectId }))).serverOrigin
      expect(await origin()).toMatchObject({ serverName: 'SRV-BUERO', path: `${LINDENGASSE}/Pläne/S-101_D.pdf`, at: SECTION, modified: '2026-12-02T08:00:00.000Z', keptBy: ANNA.userId, versionId: expect.any(String) })
      expect(stored.staged()).toBe(0)
      await connection.unlinkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      expect(await origin()).toMatchObject({ path: `${LINDENGASSE}/Pläne/S-101_D.pdf`, at: null })
    })

    it('is said on every row of the file, to everybody who sees the document, with a newer state on the server, until the document is gone', async () => {
      const { program } = await linked()
      const said = async (session: AuthorizedSession, question: ServerQuestion) => {
        const answer = await service.browseServer(session, projectId, question)
        const rows = (answer.entries ?? answer.files) as { path: string; in_project?: InProject }[]
        return rows.flatMap(({ path, in_project }) => (in_project ? [{ path, in_project }] : []))
      }
      const looks: ServerQuestion[] = [
        { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' },
        { how: 'glob', pattern: '**/*.pdf' },
        { how: 'grep', pattern: 'Index D' },
        { how: 'read', paths: [SECTION, '/server/2024_017 Lindengasse/weg.pdf'] },
      ]
      for (const look of looks) expect(await said(ANNA, look)).toEqual([])
      const [{ documentId }] = await keep(ANNA, SECTION)
      const checked = () => execute(sql`UPDATE documents SET screening_outcome = 'clean', screened_hash = content_hash WHERE id = ${documentId}`)
      expect(await said(ANNA, looks[0])).toHaveLength(1)
      expect(await said(BEN, looks[0])).toEqual([])
      expect(await said(ADMIN, looks[0])).toHaveLength(1)
      await checked()
      for (const look of looks) expect(await said(BEN, look)).toEqual([{ path: SECTION, in_project: { document_id: documentId, newer: false } }])
      program.write(`${LINDENGASSE}/Pläne/S-101_D.pdf`, 'Schnitt A-A, Index D, korrigiert', '2026-12-02T08:00:00.000Z')
      expect(await said(BEN, looks[0])).toEqual([{ path: SECTION, in_project: { document_id: documentId, newer: true } }])
      await keep(BEN, SECTION)
      await checked()
      expect(await said(ANNA, looks[0])).toEqual([{ path: SECTION, in_project: { document_id: documentId, newer: false } }])
      await execute(sql`DELETE FROM documents WHERE id = ${documentId}`)
      expect(await said(ANNA, looks[0])).toEqual([])
    })

    it('makes one document when two people keep the same file at once', async () => {
      await linked()
      const kept = (await Promise.all([keep(ANNA, SECTION), keep(BEN, SECTION), keep(ANNA, SECTION)])).flat()
      expect(new Set(kept.map(({ documentId }) => documentId)).size).toBe(1)
      expect(kept.map(({ status }) => status).toSorted()).toEqual(['already_there', 'already_there', 'kept'])
      expect(await documentsNow()).toHaveLength(1)
    })

    it('stops at the files whose folder was unlinked meanwhile', async () => {
      const { program, serverId } = await linked()
      const names = ['1.pdf', '2.pdf', '3.pdf', '4.pdf', '5.pdf']
      for (const name of names) program.write(`${LINDENGASSE}/${name}`, name)
      let unlinked = () => {}
      const unlinking = new Promise<void>((resolve) => (unlinked = resolve))
      program.before = async ({ name }) => (name === 'send' ? unlinking : undefined)
      const keeping = keep(ANNA, ...names.map((name) => `/server/2024_017 Lindengasse/${name}`))
      await vi.waitFor(async () => expect(await waitingCalls()).toBe(4))
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte' })
      await connection.unlinkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      unlinked()
      const kept = await keeping
      expect(kept.map(({ status }) => status)).toEqual(['kept', 'kept', 'kept', 'kept', 'failed'])
      expect(kept[4].reason).toContain('none of the folders linked')
      expect(program.answered.filter(({ name }) => name === 'send')).toHaveLength(4)
    })

    it('holds a file only for seconds, and renews that while it works', async () => {
      const { program } = await linked()
      let finish = () => {}
      const finished = new Promise<void>((resolve) => (finish = resolve))
      program.before = async ({ name }) => (name === 'send' ? finished : undefined)
      const keeping = keep(ANNA, SECTION)
      const heldFor = async () => Number((await execute<{ seconds: string }>(sql`SELECT extract(epoch FROM held_until - now()) AS seconds FROM file_server_keeps`))[0]?.seconds)
      await vi.waitFor(async () => expect(await heldFor()).toBeGreaterThan(18))
      expect(await heldFor()).toBeLessThanOrEqual(20)
      await vi.waitFor(async () => expect(await heldFor()).toBeLessThan(16), { timeout: 6_000, interval: 100 })
      await vi.waitFor(async () => expect(await heldFor()).toBeGreaterThan(18), { timeout: 6_000, interval: 100 })
      finish()
      expect(await keeping).toMatchObject([{ status: 'kept' }])
      expect(await heldFor()).toBeNaN()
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
      const [first] = await keepIn(null, SECTION)
      const [other] = await keepIn(null, '/server/2024_017 Lindengasse/Alt/S-101_D.pdf')
      expect(other).toMatchObject({ status: 'kept', reason: expect.stringContaining('S-101_D.pdf') })
      expect(other.name).not.toBe('S-101_D.pdf')
      expect(await keep(ANNA, '/server/2024_017 Lindengasse/Kopie/S-101_D.pdf')).toMatchObject([{ status: 'already_there', documentId: first.documentId }])
      expect(await documentsNow()).toHaveLength(2)
    })

    it('files nothing under a name the project has until somebody says what to do', async () => {
      const { program } = await linked()
      const other = '/server/2024_017 Lindengasse/Alt/S-101_D.pdf'
      program.write(`${LINDENGASSE}/Alt/S-101_D.pdf`, 'ein anderer Schnitt')
      const [{ documentId }] = await keepIn(null, SECTION)
      const say = async (sameName: 'ask' | 'replace') => (await service.keepServerFiles(ANNA, projectId, { paths: [other], folderId: null, sameName }, REQUEST())).files
      expect(await say('ask')).toEqual([{ path: other, status: 'name_taken', documentId: null, name: 'S-101_D.pdf', conflict: expect.objectContaining({ existingName: 'S-101_D.pdf', suggestedName: expect.any(String) }) }])
      expect(await documentsNow()).toHaveLength(1)
      expect(await linksOf(documentId!)).toHaveLength(1)
      expect(await say('replace')).toMatchObject([{ status: 'new_version', documentId, name: 'S-101_D.pdf' }])
      expect(await documentsNow()).toHaveLength(1)
      expect(await say('ask')).toMatchObject([{ status: 'already_there', documentId }])
    })

    describe('a plan the project already holds under another name', () => {
      const FROM = '/server/2024_017 Lindengasse/04_Ausführung/Pläne'
      const say = async (index: string, sameName?: 'ask' | 'replace' | 'keep_both') => (await service.keepServerFiles(ANNA, projectId, { paths: [`${FROM}/LG12_AP_EG_Grundriss_Index_${index}.pdf`], sameName }, REQUEST())).files

      async function heldByHand(filename: string, text: string): Promise<string> {
        const { program } = await linked()
        for (const index of ['A', 'B', 'C']) program.write(`${LINDENGASSE}/04_Ausführung/Pläne/LG12_AP_EG_Grundriss_Index_${index}.pdf`, `Erdgeschoss, Index ${index}`)
        program.write(`${LINDENGASSE}/Von Hand/${filename}`, text)
        const [{ documentId }] = await keepIn(null, `/server/2024_017 Lindengasse/Von Hand/${filename}`)
        await execute(sql`DELETE FROM file_server_kept_files WHERE document_id = ${documentId}`)
        await allChecked()
        return documentId!
      }

      const answered = async (index: string, documentId: string, folderId?: string | null) =>
        (await service.keepServerFiles(ANNA, projectId, { paths: [`${FROM}/LG12_AP_EG_Grundriss_Index_${index}.pdf`], documentId, folderId }, REQUEST())).files

      it.each(['EG_Grundriss_Index_C.pdf', 'EG_Grundriss_Index_B.pdf', 'LG12_AP_EG_Grundriss_Index_B.pdf', 'LG12_AP_EG_Grundriss_Index_C.pdf'])('asks before it becomes the new revision of %s, and files nothing', async (held) => {
        const documentId = await heldByHand(held, 'vom Büro hochgeladen')
        expect(await say('C', 'ask')).toMatchObject([{ status: 'name_taken', documentId: null, conflict: { existingDocumentId: documentId, existingName: held, samePlan: true } }])
        expect(await documentsNow()).toHaveLength(1)
      })

      it.each([undefined, 'replace', 'keep_both'] as const)('never replaces another discipline’s sheet by itself, told %s, into a folder of its own or not', async (sameName) => {
        const services = '/server/2024_017 Lindengasse/Haustechnik/LG12_HKLS_EG_Grundriss_Index_C.pdf'
        const architects = await heldByHand('EG_Grundriss_Index_C.pdf', 'Grundriss der Architektin')
        programs.at(-1)!.write(`${LINDENGASSE}/Haustechnik/LG12_HKLS_EG_Grundriss_Index_C.pdf`, 'Heizung, Lüftung, Sanitär')
        const [filed] = (await service.keepServerFiles(ANNA, projectId, { paths: [services], sameName, folderId: sameName ? await newFolder('HKLS') : undefined }, REQUEST())).files
        expect(filed).toMatchObject({ status: 'kept', reason: expect.stringContaining(architects) })
        expect(filed.follows).toBeUndefined()
        expect(await documentsNow()).toHaveLength(2)
      })

      it('files it as the later state of the plan the person named, where that lies, and tells of the next index from then on', async () => {
        const documentId = await heldByHand('EG_Grundriss_Index_C.pdf', 'vom Büro hochgeladen')
        const [filed] = await answered('C', documentId)
        expect(filed).toMatchObject({ status: 'new_version', name: 'LG12_AP_EG_Grundriss_Index_C.pdf', filedIn: { folderId: null, isNew: false }, follows: { documentId, name: 'EG_Grundriss_Index_C.pdf' } })
        expect(await documentsNow()).toHaveLength(2)
        expect(await foldersNow()).toEqual([])
        expect(await say('C', 'ask')).toMatchObject([{ status: 'already_there', documentId: filed.documentId }])
        programs.at(-1)!.write(`${LINDENGASSE}/04_Ausführung/Pläne/LG12_AP_EG_Grundriss_Index_D.pdf`, 'Index D', '2027-01-04T08:00:00.000Z')
        expect((await originNow(ANNA, filed.documentId!)).standing).toMatchObject({ likely: { path: `${FROM}/LG12_AP_EG_Grundriss_Index_D.pdf`, newer: true } })
      })

      it('remembers that both were kept: neither the same file nor its next index asks again', async () => {
        await heldByHand('EG_Grundriss_Index_B.pdf', 'vom Büro hochgeladen')
        const [beside] = await say('B', 'keep_both')
        expect(beside.status).toBe('kept')
        expect(await say('B', 'ask')).toMatchObject([{ status: 'already_there', documentId: beside.documentId }])
        await allChecked()
        expect(await say('C', 'ask')).toMatchObject([{ status: 'kept' }])
      })

      it('copies many without replacing one, and in the background only what the person said of each', async () => {
        const runs = asRequests(await import('./keep-runs/service'), ({ organizationId, userId }, run) => withTenant({ organizationId, userId }, run))
        const job = await import('./keep-runs/job')
        const documentId = await heldByHand('EG_Grundriss_Index_B.pdf', 'vom Büro hochgeladen')
        const path = `${FROM}/LG12_AP_EG_Grundriss_Index_C.pdf`
        const ended = async (id: string) => {
          while (!(await job.runKeepServerFilesSlice(ANNA, { runId: id, requester: { userId: ANNA.userId, email: ANNA.email } })).done);
          return (await runs.getKeepRun(ANNA, projectId, id, 0)).files
        }
        const asking = await runs.startKeepRun(ANNA, projectId, { paths: [path], sameName: 'ask' })
        expect(await ended(asking.id)).toMatchObject([{ status: 'name_taken', conflict: { existingDocumentId: documentId, samePlan: true } }])
        await runs.continueKeepRun(ANNA, projectId, asking.id, { choices: [{ path, choice: 'replace' }] })
        expect(await ended(asking.id)).toMatchObject([{ status: 'new_version', follows: { documentId } }])
        const replacing = await runs.startKeepRun(ANNA, projectId, { folder: FROM, sameName: 'replace' })
        for (const file of await ended(replacing.id)) expect(file).toMatchObject({ status: 'kept' })
      })

      it('knows the same content for the same plan, and leaves an earlier index and another sheet alone', async () => {
        const documentId = await heldByHand('EG_Grundriss_Index_C.pdf', 'Erdgeschoss, Index C')
        expect(await say('C', 'ask')).toMatchObject([{ status: 'already_there', documentId }])
        expect(await say('B', 'ask')).toMatchObject([{ status: 'kept' }])
      })
    })

    it('files the next index of a sheet under its own name, as the later one of that sheet', async () => {
      const { program } = await linked()
      const [{ documentId }] = await keep(ANNA, SECTION)
      program.write(`${LINDENGASSE}/Pläne/S-101_E.pdf`, 'Schnitt A-A, Index E', '2026-12-20T08:00:00.000Z')
      const next = '/server/2024_017 Lindengasse/Pläne/S-101_E.pdf'
      await allChecked()
      const [filed] = (await service.keepServerFiles(ANNA, projectId, { paths: [next], documentId }, REQUEST())).files
      expect(filed).toMatchObject({ status: 'new_version', name: 'S-101_E.pdf' })
      expect(filed.documentId).not.toBe(documentId)
      expect((await documentsNow()).map(({ filename }) => filename)).toEqual(['S-101_D.pdf', 'S-101_E.pdf'])
      expect((await originNow(ANNA, documentId!)).standing).toMatchObject({ state: 'same', likely: null })
      expect(await newer(ANNA)).toEqual([])
    })

    it('files it anew once the document was deleted, and knows it again after the server was connected anew', async () => {
      const { program, serverId } = await linked()
      const [first] = await keep(ANNA, SECTION)
      await connection.removeFileServer(ADMIN, serverId)
      await linked(program.machine)
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'already_there', documentId: first.documentId }])
      await execute(sql`DELETE FROM documents WHERE id = ${first.documentId}`)
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'kept' }])
    })
  })

  describe('a copy of many files, worked without anybody waiting', () => {
    const ALL = '/server/2024_017 Lindengasse'
    const NAMES = Array.from({ length: 45 }, (_, at) => `Blatt ${String(at).padStart(2, '0')}.pdf`)
    let runs: typeof import('./keep-runs/service')

    beforeAll(async () => {
      runs = asRequests(await import('./keep-runs/service'), ({ organizationId, userId }, run) => withTenant({ organizationId, userId }, run))
    })

    const many = async () => {
      const server = await linked()
      server.program.disk.clear()
      for (const name of NAMES) server.program.write(`${LINDENGASSE}/Pläne/${name}`, name)
      return server
    }
    const slice = async (runId: string, session = ANNA) => (await import('./keep-runs/job')).runKeepServerFilesSlice(session, { runId, requester: { userId: session.userId, email: session.email } })
    const now = (runId: string) => runs.getKeepRun(ANNA, projectId, runId, 0)
    const toItsEnd = async (runId: string) => {
      for (let turn = 0; turn < 10; turn += 1) if ((await slice(runId)).done) return now(runId)
      throw new Error('the copy never ended')
    }

    it('says how much a folder holds, copies all of it, and next time only what is new', async () => {
      const { program } = await many()
      const plan = () => runs.keepPlanFor(ANNA, projectId, ALL)
      expect(await plan()).toMatchObject({ files: 45, alreadyThere: 0, complete: true, bytes: NAMES.join('').length })
      const { id, status, total } = await runs.startKeepRun(ANNA, projectId, { folder: ALL })
      expect([status, total]).toEqual(['copying', 45])
      expect((await slice(id)).done).toBe(false)
      const halfway = await now(id)
      expect(halfway).toMatchObject({ status: 'copying', left: 45 - halfway.done })
      expect(halfway.done).toBeGreaterThan(0)
      expect((await runs.getKeepRun(ANNA, projectId, id, halfway.done - 1)).files).toHaveLength(1)
      expect(await toItsEnd(id)).toMatchObject({ status: 'copied', done: 45, left: 0, problem: null, counts: { kept: 45 } })
      expect(await documentsNow()).toHaveLength(45)
      expect((await foldersNow()).map(({ name }) => name)).toEqual(['Pläne'])
      await allChecked()
      await expect(runs.startKeepRun(ANNA, projectId, { folder: ALL })).rejects.toMatchObject({ details: { reason: 'nothing_to_copy' } })
      program.write(`${LINDENGASSE}/Neu.pdf`, 'neu')
      expect(await plan()).toMatchObject({ files: 1, alreadyThere: 45 })
    })

    it('waits for a server that is away, then stops with the reason, and goes on with the rest', async () => {
      const { program, serverId } = await many()
      const { id } = await runs.startKeepRun(ANNA, projectId, { folder: ALL })
      await slice(id)
      const { done } = await now(id)
      await program.stop()
      const seen = (ago: string) => execute(sql`UPDATE file_servers SET last_seen_at = now() - ${ago}::interval WHERE id = ${serverId}`)
      await seen('1 hour')
      const turn = await slice(id)
      expect(turn).toMatchObject({ done: false, notBefore: expect.any(Date) })
      expect(await now(id)).toMatchObject({ status: 'copying', done, problem: 'server_away' })
      await execute(sql`UPDATE file_server_keep_runs SET away_since = now() - interval '11 minutes'`)
      expect((await slice(id)).done).toBe(true)
      expect(await now(id)).toMatchObject({ status: 'stopped', done, left: 45 - done, problem: 'server_away' })
      expect((await runs.listKeepRuns(ANNA, projectId)).runs).toMatchObject([{ id, files: [], left: 45 - done }])
      await seen('0 seconds')
      const back = new FakeProgram(send, program.name, program.machine)
      back.token = program.token
      for (const [path, file] of program.disk) back.disk.set(path, file)
      programs.push(back)
      back.start()
      expect(await runs.continueKeepRun(ANNA, projectId, id, {})).toMatchObject({ status: 'copying', done, problem: null })
      expect(await toItsEnd(id)).toMatchObject({ status: 'copied', done: 45, counts: { kept: 45, failed: 0 } })
      expect(await documentsNow()).toHaveLength(45)
    })

    it('counts what no project takes apart, says why it stayed, and calls the folder complete without it', async () => {
      const { program } = await linked()
      program.disk.clear()
      for (const name of ['S-1.pdf', 'S-1.bak', 'plot.log']) program.write(`${LINDENGASSE}/Schnitte/${name}`, name)
      const plan = () => runs.keepPlanFor(ANNA, projectId, `${ALL}/Schnitte`)
      expect(await plan()).toMatchObject({ files: 1, bytes: 'S-1.pdf'.length, alreadyThere: 0, notTaken: 2 })
      const { id } = await runs.startKeepRun(ANNA, projectId, { folder: `${ALL}/Schnitte` })
      const { files, left } = await toItsEnd(id)
      expect(files.map(({ name, status, problem }) => [name, status, problem])).toEqual([
        ['S-1.pdf', 'kept', undefined],
        ['S-1.bak', 'failed', 'file_type'],
        ['plot.log', 'failed', 'file_type'],
      ])
      expect(left).toBe(0)
      await allChecked()
      expect(await plan()).toMatchObject({ files: 0, alreadyThere: 1, notTaken: 2 })
      await expect(runs.startKeepRun(ANNA, projectId, { folder: `${ALL}/Schnitte` })).rejects.toMatchObject({ details: { reason: 'nothing_to_copy' } })
    })

    it('asks about a plan filed by hand also where the server’s earlier index was copied just before', async () => {
      const { program } = await linked()
      program.disk.clear()
      const byHand = await uploaded('MFG-P-103_B Grundriss.pdf', 'by hand')
      for (const path of ['Archiv/MFG-P-103_A Grundriss.pdf', 'Archiv/MFG-P-103_B Grundriss.pdf', 'MFG-P-103_C Grundriss.pdf']) program.write(`${LINDENGASSE}/Grundrisse/${path}`, path)
      const { id } = await runs.startKeepRun(ANNA, projectId, { folder: `${ALL}/Grundrisse`, sameName: 'ask' })
      const { files } = await toItsEnd(id)
      const outcome = (list: typeof files) => Object.fromEntries(list.map(({ name, status, conflict }) => [name.slice(10, 11), [status, conflict?.existingDocumentId]]))
      expect(outcome(files)).toEqual({ A: ['kept', undefined], B: ['name_taken', byHand], C: ['name_taken', byHand] })
      const taken = files.filter(({ status }) => status === 'name_taken')
      await runs.continueKeepRun(ANNA, projectId, id, { choices: taken.map(({ path }) => ({ path, choice: 'keep_both' as const })) })
      expect(outcome((await toItsEnd(id)).files)).toEqual({ A: ['kept', undefined], B: ['kept', undefined], C: ['kept', undefined] })
    })

    it('puts a whole folder into the chosen one, with the folders in it', async () => {
      const { program } = await linked()
      const planning = await newFolder('02 Ausführungsplanung')
      for (const path of ['S-1.pdf', '_alt/S-0.pdf']) program.write(`${LINDENGASSE}/02 Pläne/${path}`, path)
      const { id } = await runs.startKeepRun(ANNA, projectId, { folder: `${ALL}/02 Pläne`, folderId: planning })
      const { files } = await toItsEnd(id)
      expect(files.map(({ filedIn }) => filedIn?.path).toSorted()).toEqual(['02 Ausführungsplanung', '02 Ausführungsplanung/_alt'])
      expect((await foldersNow()).map(({ name }) => name).toSorted()).toEqual(['02 Ausführungsplanung', '_alt'])
    })

    it('forgets the list of what was copied after a week, whoever started it, and never one that still copies', async () => {
      await many()
      const { sweepAbandoned } = await import('./call-repository')
      const { id } = await runs.startKeepRun(ANNA, projectId, { folder: ALL })
      const listed = async () => (await runs.listKeepRuns(ANNA, projectId)).runs.map((run) => run.id)
      const age = (days: number) => execute(sql`UPDATE file_server_keep_runs SET updated_at = now() - make_interval(days => ${days})`)
      await age(8)
      await sweepAbandoned(new Date())
      expect(await listed()).toEqual([id])
      await runs.stopKeepRun(ANNA, projectId, id)
      await age(6)
      await sweepAbandoned(new Date())
      expect(await listed()).toEqual([id])
      await age(8)
      await sweepAbandoned(new Date())
      expect(await execute(sql`SELECT id FROM file_server_keep_runs`)).toEqual([])
    })

    it('is stopped by the person who started it and seen by nobody else', async () => {
      await many()
      const { id } = await runs.startKeepRun(ANNA, projectId, { folder: ALL })
      expect((await refusalOf(runs.getKeepRun(BEN, projectId, id, 0))).status).toBe(404)
      expect((await refusalOf(runs.stopKeepRun(BEN, projectId, id))).status).toBe(404)
      expect((await runs.listKeepRuns(BEN, projectId)).runs).toEqual([])
      expect(await reasonOf(runs.forgetRun(ANNA, projectId, id))).toBe('busy')
      expect(await runs.stopKeepRun(ANNA, projectId, id)).toMatchObject({ status: 'stopped', problem: 'by_person', left: 45 })
      expect((await slice(id)).done).toBe(true)
      expect(await documentsNow()).toEqual([])
      await runs.forgetRun(ANNA, projectId, id)
      expect((await runs.listKeepRuns(ANNA, projectId)).runs).toEqual([])
    })

    it('leaves files whose name is taken to the person, and copies them as chosen', async () => {
      const { program } = await linked()
      program.disk.clear()
      const paths = ['A', 'B', 'C', 'D'].map((folder) => `${ALL}/${folder}/Plan.pdf`)
      for (const [at, folder] of ['A', 'B', 'C', 'D'].entries()) program.write(`${LINDENGASSE}/${folder}/Plan.pdf`, `Stand ${at}`)
      await keepIn(null, paths[0])
      const { id } = await runs.startKeepRun(ANNA, projectId, { paths: paths.slice(1), folderId: null, sameName: 'ask' })
      expect(await toItsEnd(id)).toMatchObject({ status: 'copied', left: 0, counts: { name_taken: 3 } })
      expect(await reasonOf(runs.continueKeepRun(ANNA, projectId, id, {}))).toBe('nothing_to_copy')
      await runs.continueKeepRun(ANNA, projectId, id, { choices: [{ path: paths[1], choice: 'skip' }, { path: paths[2], choice: 'keep_both' }, { path: paths[3], choice: 'replace' }] })
      expect(await toItsEnd(id)).toMatchObject({ status: 'copied', total: 2, counts: { kept: 1, new_version: 1, name_taken: 0 } })
      expect(await documentsNow()).toHaveLength(2)
    })

    it('ends for somebody who lost the project, and copies nothing more', async () => {
      await many()
      const { id } = await runs.startKeepRun(ANNA, projectId, { folder: ALL })
      access.strangers.add(ANNA.userId)
      expect((await slice(id)).done).toBe(true)
      access.strangers.clear()
      expect(await now(id)).toMatchObject({ status: 'stopped', done: 0, problem: expect.any(String) })
      expect(await documentsNow()).toEqual([])
    })

    it('takes no more than one copy may hold, and says how many there are', async () => {
      const { program } = await linked()
      for (let at = 0; at < 5001; at += 1) program.write(`${LINDENGASSE}/Archiv/${at}.pdf`, 'x')
      expect(await runs.keepPlanFor(ANNA, projectId, `${ALL}/Archiv`)).toMatchObject({ files: 5001, most: 5000 })
      expect(await reasonOf(runs.startKeepRun(ANNA, projectId, { folder: `${ALL}/Archiv` }))).toBe('too_many')
    })
  })

  describe('where a copy goes', () => {
    const PLANS = '/server/2024_017 Lindengasse/Pläne'
    const look = (folder = PLANS) => service.filingPlaceFor(ANNA, projectId, folder)

    it('is a folder of the same name, made with the first file and not by asking', async () => {
      await linked()
      expect(await look()).toEqual({ folderId: null, path: 'Pläne', isNew: true })
      expect(await foldersNow()).toEqual([])
      expect((await keep(ANNA, `${PLANS}/weg.pdf`))[0]).toMatchObject({ status: 'failed', problem: 'not_found' })
      expect(await foldersNow()).toEqual([])
      const kept = await keep(ANNA, SECTION, `${PLANS}/S-101_C.pdf`)
      const [folder, ...others] = await foldersNow()
      expect([folder.name, others]).toEqual(['Pläne', []])
      expect(kept.map(({ filedIn }) => filedIn)).toEqual([{ folderId: folder.id, path: 'Pläne', isNew: true }, { folderId: folder.id, path: 'Pläne', isNew: true }])
      expect(await Promise.all(kept.map(({ documentId }) => folderOf(documentId)))).toEqual([folder.id, folder.id])
      expect(await look()).toEqual({ folderId: folder.id, path: 'Pläne', isNew: false })
    })

    it('is the numbered folder the project has for it, with what is missing below', async () => {
      const { program } = await linked()
      const plans = await newFolder('02 Pläne')
      program.write(`${LINDENGASSE}/Pläne/Statik/S-201.pdf`, 'Decke')
      expect(await look()).toEqual({ folderId: plans, path: '02 Pläne', isNew: false })
      const [{ filedIn, documentId }] = await keep(ANNA, `${PLANS}/Statik/S-201.pdf`)
      expect(filedIn).toMatchObject({ path: '02 Pläne/Statik', isNew: true })
      expect(await foldersNow()).toEqual([expect.objectContaining({ id: plans, parent_id: null }), { id: await folderOf(documentId), name: 'Statik', parent_id: plans }])
    })

    it('is where people put the copies from that folder before', async () => {
      await linked()
      await newFolder('Pläne')
      const chosen = await newFolder('Einreichung')
      const [first] = await keepIn(chosen, `${PLANS}/S-101_C.pdf`)
      expect(first).not.toHaveProperty('filedIn')
      const [second] = await keep(ANNA, SECTION)
      expect(second.filedIn).toEqual({ folderId: chosen, path: 'Einreichung', isNew: false })
    })

    it('offers the folder with the same number before it makes a second one, and keeps to what was chosen', async () => {
      const { program } = await linked()
      const planning = await newFolder('02 Ausführungsplanung')
      for (const path of ['S-1.pdf', 'S-2.pdf', '_alt/S-0.pdf']) program.write(`${LINDENGASSE}/02 Pläne/${path}`, path)
      const from = '/server/2024_017 Lindengasse/02 Pläne'
      expect(await look(from)).toEqual({ folderId: null, path: '02 Pläne', isNew: true, startsTree: true, alike: { folderId: planning, path: '02 Ausführungsplanung' } })
      await keepIn(planning, `${from}/S-1.pdf`)
      const [beside, below] = await keep(ANNA, `${from}/S-2.pdf`, `${from}/_alt/S-0.pdf`)
      expect(beside.filedIn).toEqual({ folderId: planning, path: '02 Ausführungsplanung', isNew: false })
      expect(below.filedIn).toMatchObject({ path: '02 Ausführungsplanung/_alt', isNew: true })
    })

    it('is the folder of a like name, whatever the numbers and however deep the server’s folder is', async () => {
      const { program } = await linked()
      const planning = await newFolder('02 Ausführungsplanung')
      await newFolder('04 Fotos')
      for (const path of ['Pläne/AP_1.pdf', 'Pläne/AP_2.pdf', 'Pläne/alt/AP_0.pdf']) program.write(`${LINDENGASSE}/04_Ausführung/${path}`, path)
      const from = '/server/2024_017 Lindengasse/04_Ausführung/Pläne'
      expect(await look(from)).toEqual({ folderId: planning, path: '02 Ausführungsplanung', isNew: false })
      const [first] = await keep(ANNA, `${from}/AP_1.pdf`)
      expect(first.filedIn).toEqual({ folderId: planning, path: '02 Ausführungsplanung', isNew: false })
      program.write(`${LINDENGASSE}/04_Ausführung/Details/D_1.pdf`, 'Detail')
      const { keeperOf } = await import('./keep-service')
      const whole = await withTenant(ANNA, () => keeperOf(ANNA, projectId, undefined, '/server/2024_017 Lindengasse/04_Ausführung'))
      expect((await withTenant(ANNA, () => whole({ path: '/server/2024_017 Lindengasse/04_Ausführung/Details/D_1.pdf' }, 'ask'))).filedIn).toMatchObject({ path: '02 Ausführungsplanung/Details', isNew: true })
      const [beside, below] = await keep(ANNA, `${from}/AP_2.pdf`, `${from}/alt/AP_0.pdf`)
      expect(beside.filedIn).toEqual({ folderId: planning, path: '02 Ausführungsplanung', isNew: false })
      expect(below.filedIn).toMatchObject({ path: '02 Ausführungsplanung/alt', isNew: true })
    })

    it('is the deeper folder of that very name rather than a like one above it, and a whole folder stays together', async () => {
      const { program } = await linked()
      const permit = await newFolder('01 Einreichung')
      const reports = await newFolder('03 Gutachten')
      for (const path of ['Gutachten/Brandschutz.pdf', 'Gutachten/alt/Schall.pdf', 'Formulare/Ansuchen.pdf']) program.write(`${LINDENGASSE}/03_Einreichung/${path}`, path)
      const from = '/server/2024_017 Lindengasse/03_Einreichung'
      const filed = async (...paths: string[]) => (await keep(ANNA, ...paths.map((path) => `${from}/${path}`))).map(({ filedIn }) => filedIn?.folderId)
      expect(await look(`${from}/Gutachten`)).toEqual({ folderId: reports, path: '03 Gutachten', isNew: false })
      const { keeperOf } = await import('./keep-service')
      const wholeOf = async (folder: string) => {
        const copy = await withTenant(ANNA, () => keeperOf(ANNA, projectId, undefined, folder))
        return (await withTenant(ANNA, () => copy({ path: `${from}/Gutachten/alt/Schall.pdf` }, 'ask'))).filedIn?.path
      }
      expect(await filed('Gutachten/Brandschutz.pdf', 'Formulare/Ansuchen.pdf')).toEqual([reports, permit])
      await execute(sql`DELETE FROM documents`)
      expect(await wholeOf(`${from}/Gutachten`)).toBe('03 Gutachten/alt')
      await execute(sql`DELETE FROM documents`)
      expect(await wholeOf(from)).toBe('01 Einreichung/Gutachten/alt')
    })

    it('says when a copy would start a folder of its own beside those the project made for itself', async () => {
      const { program } = await linked()
      const own = await newFolder('01 Einreichung')
      expect(await look()).toEqual({ folderId: null, path: 'Pläne', isNew: true, startsTree: true })
      program.write(`${LINDENGASSE}/Einreichung/Pläne/E-1.pdf`, 'Lageplan')
      expect(await look('/server/2024_017 Lindengasse/Einreichung/Pläne')).toEqual({ folderId: own, path: '01 Einreichung/Pläne', isNew: true })
    })

    it('does not ask in a project whose folders all came from the server', async () => {
      const { program } = await linked()
      await keep(ANNA, SECTION)
      program.write(`${LINDENGASSE}/Fotos/1.pdf`, 'Baustelle')
      expect(await look('/server/2024_017 Lindengasse/Fotos')).toEqual({ folderId: null, path: 'Fotos', isNew: true })
    })

    it('is the top of the project for what lies loose in the linked folder, and for whoever asks for it', async () => {
      await linked()
      const [minutes] = await keep(ANNA, '/server/2024_017 Lindengasse/Protokoll 14.pdf')
      const [section] = await keepIn(null, SECTION)
      expect([minutes.filedIn, await folderOf(minutes.documentId), await folderOf(section.documentId)]).toEqual([{ folderId: null, path: '', isNew: false }, null, null])
    })

    it('stays where the document lies when a later state comes', async () => {
      const { program } = await linked()
      const [{ documentId }] = await keepIn(null, SECTION)
      await newFolder('Pläne')
      program.write(IN_PLANS, 'Schnitt A-A, Index D, korrigiert', '2026-12-02T08:00:00.000Z')
      const [later] = await keep(ANNA, SECTION)
      expect(later).toMatchObject({ status: 'new_version', documentId })
      expect(later).not.toHaveProperty('filedIn')
      expect(await folderOf(documentId)).toBeNull()
    })

    it('is said only of a folder linked to the project, to somebody who sees it', async () => {
      await linked()
      expect(await reasonOf(look('/server/Anderes Projekt/Pläne'))).toBe('unknown_path')
      access.strangers.add(ANNA.userId)
      expect((await refusalOf(look())).status).toBe(404)
    })

    it('names the document that already holds the same under another name', async () => {
      const { program } = await linked()
      const [section] = await keep(ANNA, SECTION)
      program.write(`${LINDENGASSE}/Pläne/Schnitt final.pdf`, PLAN)
      expect((await keep(ANNA, `${PLANS}/Schnitt final.pdf`))[0]).toMatchObject({ status: 'kept', sameAs: { documentId: section.documentId, name: 'S-101_D.pdf' } })
      expect(section).not.toHaveProperty('sameAs')
    })
  })

  describe('a document that came another way', () => {
    const sent = (program: FakeProgram) => program.answered.filter(({ name, arguments: asked }) => name === 'send' && !asked.fingerprint && asked.max_bytes !== 1)

    it('is found by its name and content once its details are open, and nothing leaves the server for it', async () => {
      const { program } = await linked()
      const documentId = await uploaded()
      const same = { state: 'same', modified: '2026-11-20T08:00:00.000Z', likely: null }
      expect(await originNow(ANNA, documentId)).toEqual({ origin: expect.objectContaining({ path: IN_PLANS, at: SECTION, keptBy: 'recognised', versionId: null }), standing: same })
      expect(await originNow(BEN, documentId)).toMatchObject({ standing: same })
      expect(await linksOf(documentId)).toHaveLength(1)
      expect(sent(program)).toEqual([])
      expect(stored.staged()).toBe(0)
      const { entries } = (await service.browseServer(BEN, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })) as { entries: { path: string; in_project?: InProject }[] }
      expect(entries.find(({ path }) => path === SECTION)?.in_project).toEqual({ document_id: documentId, newer: false })
      program.write(IN_PLANS, 'Schnitt A-A, Index D, korrigiert', '2026-12-02T08:00:00.000Z')
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'new_version', documentId }])
    })

    it('is never linked by its name alone, nor to a file the project has as another document', async () => {
      const { program } = await linked()
      const other = await uploaded('S-101_D.pdf', 'Schnitt B-B, Index D')
      expect(await originNow(ANNA, other)).toEqual({ origin: null, standing: null, alike: [{ path: SECTION, modified: '2026-11-20T08:00:00.000Z', newer: false, differs: false }], sawEveryAlike: true })
      expect(program.answered.filter(({ arguments: asked }) => asked.fingerprint), 'both plans of its size are compared').toHaveLength(2)
      const [first] = await keep(ANNA, SECTION)
      const twin = await uploaded()
      expect(twin).not.toBe(first.documentId)
      expect(await originNow(ANNA, twin)).toMatchObject({ origin: null, standing: null })
    })

    it.each([
      ['a linked folder that does not answer', { outcome: 'failed', error: { code: 'timeout', message: 'late' } }],
      ['a folder nobody may open', { outcome: 'completed', result: { files: [], total: 0, complete: false, unopened: ['Plankopf'] } }],
    ] as const)('is not called the same, nor linked, while %s may hold a later one', async (_, answer) => {
      background.on = true
      const { program, serverId } = await linked()
      program.disk.delete(IN_PLANS)
      program.write(`${LINDENGASSE}/_Alt/S-101_D.pdf`, PLAN).write('Projekte/Lindengasse Ausführung/S-101_D.pdf', 'Schnitt A-A, Index E', '2026-12-20T08:00:00.000Z')
      let asked = 0
      program.before = async (call) => {
        if (call.name !== 'glob' || !String(call.arguments.folder).endsWith('Ausführung')) return undefined
        asked += 1
        return answer
      }
      const documentId = await uploaded()
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/Lindengasse Ausführung' })
      await vi.waitFor(() => expect(asked).toBeGreaterThan(0), { timeout: 12_000, interval: 100 })
      expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: `${LINDENGASSE}/_Alt/S-101_D.pdf` }, standing: null })
      expect(await linksOf(documentId)).toEqual([])
      program.before = async () => undefined
      expect(await originNow(ANNA, documentId)).toMatchObject({ standing: { state: 'same', likely: { modified: '2026-12-20T08:00:00.000Z' } } })
    }, 40_000)

    it('takes the newest of several with the same content', async () => {
      const { program } = await linked()
      program.write(`${LINDENGASSE}/Alt/S-101_D.pdf`, PLAN, '2026-10-01T08:00:00.000Z').write(`${LINDENGASSE}/Kopie/S-101_D.pdf`, PLAN, '2026-10-02T08:00:00.000Z').write(`${LINDENGASSE}/Anders/S-101_D.pdf`, 'Schnitt A-A, Index X')
      const documentId = await uploaded()
      expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: IN_PLANS }, standing: { state: 'same', likely: null } })
      const looks = program.answered.length
      expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: IN_PLANS }, standing: { state: 'same' } })
      expect(program.answered.slice(looks)).toMatchObject([{ name: 'send', arguments: { path: 'Pläne/S-101_D.pdf' } }, { name: 'list', arguments: { path: 'Pläne' } }])
      expect(program.answered[looks].arguments).not.toHaveProperty('fingerprint')
    })

    it('is found by itself after its folder was linked and after it was uploaded, for the documents nobody else sees too', async () => {
      background.on = true
      const { serverId } = await connected()
      const before = await uploaded()
      await execute(sql`UPDATE documents SET screening_outcome = NULL, screened_hash = NULL WHERE id = ${before}`)
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      await vi.waitFor(async () => expect(await linksOf(before)).toEqual([{ path: IN_PLANS, kept_by: 'recognised' }]), { timeout: 8_000, interval: 100 })
      const { entries } = (await service.browseServer(BEN, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })) as { entries: object[] }
      expect(entries.filter((entry) => 'in_project' in entry)).toEqual([])
      expect((await refusalOf(originNow(BEN, before))).status).toBe(404)
      const minutes = await uploaded('Protokoll 14.pdf', 'Die Tür T04 wird als EI2 30-C ausgeführt.')
      const { lookSoon } = await import('./recognise')
      await withTenant({ organizationId: ORG, userId: ANNA.userId }, async () => lookSoon(ANNA, projectId, minutes))
      await vi.waitFor(async () => expect(await linksOf(minutes)).toHaveLength(1), { timeout: 8_000, interval: 100 })
      const { manyInOneGo } = await import('./keep-check')
      expect(await manyInOneGo(ANNA, projectId, Array.from({ length: 10 }, (_, at) => `/server/${at}`))).toBeNull()
    }, 30_000)

    it('is not called the same while a later file of its name lies there, however often somebody looks', async () => {
      const { program } = await linked()
      program.disk.delete(IN_PLANS)
      program.write(`${LINDENGASSE}/_Alt/S-101_D.pdf`, PLAN).write(`${LINDENGASSE}/Ausführung/S-101_D.pdf`, 'tragende Wand verschoben', '2026-12-20T08:00:00.000Z')
      const documentId = await uploaded()
      const likely = { path: '/server/2024_017 Lindengasse/Ausführung/S-101_D.pdf', modified: '2026-12-20T08:00:00.000Z', newer: false }
      for (let look = 0; look < 2; look += 1) expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: `${LINDENGASSE}/_Alt/S-101_D.pdf` }, standing: { likely } })
      expect(await linksOf(documentId)).toEqual([])
    })

    it('tells nobody who may not look there where its file lies', async () => {
      await linked()
      const documentId = await uploaded()
      expect((await originNow(ANNA, documentId)).origin).toMatchObject({ path: IN_PLANS })
      const { serverOriginOf } = await import('./server-origin')
      const known = (session: AuthorizedSession) => withTenant({ organizationId: ORG, userId: session.userId }, () => serverOriginOf(session, { id: documentId, projectId }))
      expect((await known(ANNA)).serverOrigin).toMatchObject({ path: IN_PLANS })
      const without = sessionOf('user_reader', { featureFlags: [] })
      expect([(await originNow(without, documentId)).origin, (await known(without)).serverOrigin]).toEqual([null, null])
      access.closed = true
      expect([(await originNow(ANNA, documentId)).origin, (await known(ANNA)).serverOrigin]).toEqual([null, null])
    })

    it('is looked for only as long as its folder is linked', async () => {
      background.on = true
      const { program, serverId } = await connected()
      const documents: string[] = []
      for (const at of [1, 2, 3, 4]) {
        program.write(`${LINDENGASSE}/P${at}.pdf`, `Plan ${at}`)
        documents.push(await uploaded(`P${at}.pdf`, `Plan ${at}`))
      }
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      const read = () => program.answered.filter(({ arguments: asked }) => asked.fingerprint).length
      program.before = async ({ arguments: asked }) => {
        if (asked.fingerprint) await connection.unlinkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      }
      await vi.waitFor(() => expect(read()).toBe(1), { timeout: 15_000 })
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      expect(read()).toBe(1)
      expect((await Promise.all(documents.map(linksOf))).flat()).toEqual([])
    }, 40_000)

    it('is found among more than a thousand, and one file is the origin of one document', async () => {
      background.on = true
      const { serverId } = await connected()
      const one = await uploaded()
      await execute(sql`INSERT INTO documents (organization_id, project_id, filename, file_id, file_size, content_hash, collection_name, status, created_by)
        SELECT organization_id, project_id, 'Nur hier ' || n || '.pdf', gen_random_uuid(), 7, 'sha256:' || md5(n::text) || md5(n::text), collection_name, status, created_by FROM documents, generate_series(1, 2100) n WHERE id = ${one}`)
      const twin = await uploaded()
      await execute(sql`UPDATE documents SET filename = 'S-101_D.pdf', collection_name = ${`c_${randomUUID()}`} WHERE id = ${twin}`)
      const minutes = await uploaded('Protokoll 14.pdf', 'Die Tür T04 wird als EI2 30-C ausgeführt.')
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      await vi.waitFor(async () => expect((await Promise.all([one, twin, minutes].map(linksOf))).flat()).toHaveLength(2), { timeout: 25_000, interval: 200 })
      await new Promise((resolve) => setTimeout(resolve, 4_000))
      expect([...(await linksOf(one)), ...(await linksOf(twin))]).toHaveLength(1)
      expect(await linksOf(minutes)).toHaveLength(1)
    }, 60_000)

    it('stops being looked for when nobody waits: the others have the server to themselves', async () => {
      const { program } = await linked()
      const documentId = await uploaded()
      let working = 0
      let finish = () => {}
      const finished = new Promise<void>((resolve) => (finish = resolve))
      program.before = async ({ arguments: asked }) => {
        if (!asked.fingerprint) return
        working += 1
        await finished
      }
      const left = new AbortController()
      const looks = Array.from({ length: 8 }, () => originNow(ANNA, documentId, left.signal).catch(() => null))
      await vi.waitFor(() => expect(working).toBe(8), { timeout: 5_000 })
      left.abort()
      await Promise.all(looks)
      expect(await service.browseServer(BEN, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })).toMatchObject({ total: 2 })
      finish()
    }, 30_000)

    it('stays as it is with a program from before fingerprints, a server that is away and a person who may not look there', async () => {
      const { program } = await linked()
      const nothing = { origin: null, standing: null }
      const documentId = await uploaded()
      program.knowsFingerprints = false
      expect(await originNow(ANNA, documentId)).toMatchObject(nothing)
      expect(sent(program)).toEqual([])
      const [{ documentId: kept }] = await keep(ANNA, '/server/2024_017 Lindengasse/Protokoll 14.pdf')
      expect(await originNow(ANNA, kept!)).toMatchObject({ standing: { state: 'same' } })
      program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'T04 bleibt.', '2026-12-20T08:00:00.000Z')
      expect(await originNow(ANNA, kept!)).toMatchObject({ standing: { state: 'newer', modified: '2026-12-20T08:00:00.000Z' } })
      program.knowsFingerprints = true
      expect(await originNow(sessionOf('user_anna', { featureFlags: [] }), documentId)).toEqual(nothing)
      access.closed = true
      expect(await originNow(ANNA, documentId)).toEqual(nothing)
      access.closed = false
      await program.stop()
      await execute(sql`UPDATE file_servers SET last_seen_at = now() - interval '1 hour'`)
      expect(await originNow(ANNA, documentId)).toEqual({ ...nothing, away: true })
      expect(await originNow(ANNA, kept!)).toMatchObject({ origin: { path: `${LINDENGASSE}/Protokoll 14.pdf` }, standing: null, away: true })
    })

    it('is told of the later index of the very same name, and shown what is merely called alike, wherever they lie and whatever else their names say', async () => {
      const { program } = await linked()
      const at = (name: string) => `/server/2024_017 Lindengasse/04_Ausführung/${name}`
      const write = (name: string, modified: string) => program.write(`${LINDENGASSE}/04_Ausführung/${name}`, name, modified)
      write('LG12_AP_EG_Grundriss_Index_B.pdf', '2026-12-22T08:00:00.000Z')
      write('LG12_AP_EG_Grundriss_Index_C.pdf', '2026-12-19T08:00:00.000Z')
      write('LG12_AP_EG_Grundriss_Index_D.pdf', '2026-12-20T08:00:00.000Z')
      write('LG12_ELT_EG_Elektroplan.pdf', '2026-12-01T08:00:00.000Z')
      write('LG12_ELT_OG_Elektroplan.pdf', '2026-12-01T08:00:00.000Z')
      expect(await originNow(ANNA, await uploaded('EG_Grundriss_Index_C.pdf', 'C'))).toEqual({
        origin: null,
        standing: null,
        alike: [
          { path: at('LG12_AP_EG_Grundriss_Index_D.pdf'), modified: '2026-12-20T08:00:00.000Z', newer: false, differs: true },
          { path: at('LG12_AP_EG_Grundriss_Index_C.pdf'), modified: '2026-12-19T08:00:00.000Z', newer: false, differs: true },
        ],
        sawEveryAlike: true,
      })
      expect((await originNow(ANNA, await uploaded('LG12_AP_EG_Grundriss_Index_A.pdf', 'A'))).alike?.[0]).toEqual({ path: at('LG12_AP_EG_Grundriss_Index_D.pdf'), modified: '2026-12-20T08:00:00.000Z', newer: true, differs: true })
      expect((await originNow(ANNA, await uploaded('EG_Elektro.pdf', 'E'))).alike).toEqual([{ path: at('LG12_ELT_EG_Elektroplan.pdf'), modified: '2026-12-01T08:00:00.000Z', newer: false, differs: true }])
      const { origin, alike } = await originNow(ANNA, await uploaded('Elektroplan_EG.pdf', 'LG12_ELT_EG_Elektroplan.pdf'))
      expect({ at: origin?.at, alike }, 'the same file under another name is where it came from').toEqual({ at: at('LG12_ELT_EG_Elektroplan.pdf'), alike: undefined })
      expect(await originNow(ANNA, await uploaded('Lageplan.pdf', 'L'))).toEqual({ origin: null, standing: null, sawEveryAlike: true })
    })
  })

  describe('the way back to the server', () => {
    const now = (documentId: string) => originNow(ANNA, documentId)
    async function filed() {
      const server = await linked()
      const [{ documentId }] = await keep(ANNA, SECTION)
      const move = (to: string, text = 'Schnitt A-A, Index D', modified?: string) => {
        server.program.disk.delete(IN_PLANS)
        server.program.write(to, text, modified)
      }
      return { ...server, documentId: documentId!, move }
    }

    it('follows the same file to its new folder, and to another folder linked in place of the first', async () => {
      const { documentId, move, serverId, program } = await filed()
      move(`${LINDENGASSE}/Pläne/Alt/S-101_D.pdf`)
      const moved = await now(documentId)
      expect(moved).toMatchObject({ origin: { path: `${LINDENGASSE}/Pläne/Alt/S-101_D.pdf`, at: '/server/2024_017 Lindengasse/Pläne/Alt/S-101_D.pdf' }, standing: { state: 'same' } })
      expect(await keep(ANNA, moved.origin!.at!)).toMatchObject([{ status: 'already_there', documentId }])
      program.disk.delete(`${LINDENGASSE}/Pläne/Alt/S-101_D.pdf`)
      program.write('Projekte/Fertig/Lindengasse/S-101_D.pdf', 'Schnitt A-A, Index D')
      await connection.unlinkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      expect(await now(documentId)).toMatchObject({ origin: { at: null }, standing: null })
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/Fertig/Lindengasse' })
      expect(await now(documentId)).toMatchObject({ origin: { at: '/server/Lindengasse/S-101_D.pdf' }, standing: { state: 'same' } })
    })

    it('offers a later file of the same name and takes it only when asked, as the next version of the document', async () => {
      const { documentId, move } = await filed()
      const later = '/server/2024_017 Lindengasse/Einreichung/S-101_D.pdf'
      move(`${LINDENGASSE}/Einreichung/S-101_D.pdf`, 'Schnitt A-A, Index D, Einreichung', '2026-12-20T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ origin: { at: SECTION }, standing: { state: 'gone', likely: { path: later, modified: '2026-12-20T08:00:00.000Z', newer: true } } })
      expect((await now(documentId)).standing?.state).toBe('gone')
      expect((await service.keepServerFiles(ANNA, projectId, { paths: [later], documentId }, REQUEST())).files).toMatchObject([{ status: 'new_version', documentId }])
      expect(await documentsNow()).toHaveLength(1)
      expect(await now(documentId)).toMatchObject({ origin: { at: later }, standing: { state: 'same' } })
      expect(await reasonOf(service.keepServerFiles(ANNA, projectId, { paths: [later, SECTION], documentId }, REQUEST()))).toBe('invalid')
      expect((await service.keepServerFiles(ANNA, projectId, { paths: [later], documentId: randomUUID() }, REQUEST())).files).toMatchObject([{ status: 'failed' }])
    })

    it('keeps the place in mind that a file left, and tells of what is saved there next', async () => {
      const { documentId, program } = await filed()
      program.disk.delete(IN_PLANS)
      program.write(`${LINDENGASSE}/_Alt/S-101_D.pdf`, PLAN)
      expect(await now(documentId)).toMatchObject({ origin: { path: `${LINDENGASSE}/_Alt/S-101_D.pdf` }, standing: { state: 'same', likely: null } })
      program.write(`${LINDENGASSE}/Ausführung/S-101_D.pdf`, 'tragende Wand verschoben', '2026-12-19T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ origin: { path: `${LINDENGASSE}/_Alt/S-101_D.pdf` }, standing: { likely: { path: '/server/2024_017 Lindengasse/Ausführung/S-101_D.pdf' } } })
      program.write(IN_PLANS, 'Schnitt A-A, Index D, gespeichert', '2026-12-20T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ origin: { path: IN_PLANS }, standing: { state: 'newer' } })
    })

    it('calls no state newer that is older than what was uploaded by hand, or that the document had before', async () => {
      const { documentId, program } = await filed()
      program.write(IN_PLANS, 'Schnitt A-A, Zwischenstand', '2026-12-05T08:00:00.000Z')
      await uploaded('S-101_D.pdf', 'Schnitt A-A, Endstand', { folderId: await folderOf(documentId), onConflict: { replaces: documentId } })
      expect(await now(documentId)).toMatchObject({ standing: { state: 'differs' } })
      program.write(IN_PLANS, PLAN, new Date(Date.now() + 60_000).toISOString())
      expect(await now(documentId)).toMatchObject({ standing: { state: 'behind' } })
    })

    it('says nothing of a newer project when the office puts back on the server what it had there before', async () => {
      const { documentId, program } = await filed()
      program.write(IN_PLANS, 'Schnitt A-A, falsch', '2026-12-05T08:00:00.000Z')
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'new_version', documentId }])
      program.write(IN_PLANS, PLAN, '2026-12-06T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ standing: { state: 'differs' } })
    })

    it('says in the listing and in the details the same about one file', async () => {
      const { documentId, program } = await filed()
      const both = async () => {
        const { entries } = (await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })) as { entries: { path: string; in_project?: InProject }[] }
        return [entries.find(({ path }) => path === SECTION)?.in_project, (await now(documentId)).standing?.state]
      }
      const row = { document_id: documentId, newer: false }
      expect(await both()).toEqual([row, 'same'])
      program.write(IN_PLANS, 'Schnitt A-A, vom Statiker korrigiert', '2026-11-19T16:00:00.000Z')
      expect(await both()).toEqual([{ ...row, differs: true }, 'differs'])
      program.write(IN_PLANS, 'Schnitt A-A, vom Statiker noch einmal korrigiert', '2026-12-19T16:00:00.000Z')
      expect(await both()).toEqual([{ ...row, newer: true }, 'newer'])
      program.write(IN_PLANS, PLAN, '2026-12-20T08:00:00.000Z')
      expect(await both()).toEqual([{ ...row, differs: true }, 'same'])
      expect(await both()).toEqual([row, 'same'])
    })

    it.each(['refused', 'unreadable', 'changed'] as const)('claims nothing about a file that is %s', async (problem) => {
      const { documentId, program } = await filed()
      program.write(IN_PLANS, 'Schnitt A-A, Index E', '2026-12-20T08:00:00.000Z')
      const { size, modified } = { size: PLAN.length, modified: '2026-12-20T08:00:00.000Z' }
      program.before = async ({ name, arguments: { path, fingerprint } }) => {
        if (name !== 'send') return
        if (problem === 'refused') return { outcome: 'completed', result: { path, problem } }
        return { outcome: 'completed', result: { path, size, modified, ...(fingerprint ? { problem } : {}) } }
      }
      expect(await now(documentId)).toMatchObject({ origin: { path: IN_PLANS }, standing: null })
      program.before = async () => ({ outcome: 'failed', error: { code: 'timeout', message: 'late' } })
      expect(await now(documentId)).toMatchObject({ origin: { path: IN_PLANS }, standing: null })
    })

    it('tells of the next index that lies beside the copied sheet, and of no other sheet', async () => {
      const { documentId, program } = await filed()
      program.write(`${LINDENGASSE}/Pläne/S-102_E.pdf`, 'Schnitt B-B', '2026-12-20T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ standing: { state: 'same', likely: null } })
      expect(await newer(ANNA)).toEqual([])
      program.write(`${LINDENGASSE}/Pläne/S-101_E.pdf`, 'Schnitt A-A, Index E', '2026-12-21T08:00:00.000Z')
      const next = { path: '/server/2024_017 Lindengasse/Pläne/S-101_E.pdf', modified: '2026-12-21T08:00:00.000Z' }
      expect(await now(documentId)).toMatchObject({ standing: { state: 'same', likely: { ...next, newer: true } } })
      expect(await newer(ANNA)).toEqual([{ documentId, name: 'S-101_D.pdf', ...next, isNextIndex: true }])
    })

    it.each([
      ['deleted', null],
      ['put into the archive', `${LINDENGASSE}/_Alt/S-101_D.pdf`],
    ])('tells of the next index where the copied sheet was %s when it came', async (_, archive) => {
      const { documentId, program } = await filed()
      program.disk.delete(IN_PLANS)
      if (archive) program.write(archive, PLAN)
      program.write(`${LINDENGASSE}/Pläne/S-101_E.pdf`, 'Schnitt A-A, Index E', '2026-12-21T08:00:00.000Z')
      const next = { path: '/server/2024_017 Lindengasse/Pläne/S-101_E.pdf', modified: '2026-12-21T08:00:00.000Z' }
      expect(await newer(ANNA)).toEqual([{ documentId, name: 'S-101_D.pdf', ...next, isNextIndex: true }])
      expect(await now(documentId)).toMatchObject({ origin: { path: archive ?? IN_PLANS }, standing: { state: archive ? 'same' : 'gone', likely: { ...next, newer: true } } })
      await service.keepServerFiles(ANNA, projectId, { paths: [next.path], documentId }, REQUEST())
      expect(await newer(ANNA)).toEqual([])
      expect((await now(documentId)).standing?.likely).toBeNull()
    })

    it('tells whoever copied it in their inbox, once for each later state and for all of them together', async () => {
      memberships.set(ANNA.userId, ANNA)
      const { program } = await filed()
      await keep(ANNA, '/server/2024_017 Lindengasse/Protokoll 14.pdf')
      const sweep = async () => (await import('./newer-notices')).sweepNewerStates(new Date())
      const told = () => execute<{ who: string; project: string; files: string }>(sql`SELECT recipient_user_id AS who, payload->>'subject' AS project, payload->>'excerpt' AS files FROM inbox_items WHERE type = 'file_server.newer_state' ORDER BY created_at`)
      await sweep()
      expect(await told()).toEqual([])
      program.write(`${LINDENGASSE}/Pläne/S-101_E.pdf`, 'Schnitt A-A, Index E', '2026-12-21T08:00:00.000Z')
      program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'T04 bleibt.', '2026-12-20T08:00:00.000Z')
      await sweep()
      await sweep()
      const [first, ...more] = await told()
      expect(more).toEqual([])
      expect(first).toMatchObject({ who: ANNA.userId, project: 'Lindengasse 12' })
      expect(first.files.split(', ').toSorted()).toEqual(['Protokoll 14.pdf', 'S-101_E.pdf'])
      program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'T04 bleibt doch.', '2026-12-22T08:00:00.000Z')
      await sweep()
      expect((await told()).map(({ files }) => files)).toEqual([first.files, 'Protokoll 14.pdf'])
      access.strangers.add(ANNA.userId)
      program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'T05 bleibt.', '2026-12-23T08:00:00.000Z')
      await sweep()
      expect(await told()).toHaveLength(2)
    })

    it('tells of the next index and of the change before it, together', async () => {
      const { documentId, program } = await filed()
      program.write(IN_PLANS, 'Schnitt A-A, Index D, korrigiert', '2026-12-22T08:00:00.000Z')
      program.write(`${LINDENGASSE}/Pläne/S-101_E.pdf`, 'Schnitt A-A, Index E', '2026-12-21T08:00:00.000Z')
      const next = '/server/2024_017 Lindengasse/Pläne/S-101_E.pdf'
      expect(await newer(ANNA)).toEqual([{ documentId, name: 'S-101_D.pdf', path: next, modified: '2026-12-21T08:00:00.000Z', isNextIndex: true, changed: SECTION }])
      await keep(ANNA, SECTION)
      await service.keepServerFiles(ANNA, projectId, { paths: [next], documentId }, REQUEST())
      expect(await newer(ANNA)).toEqual([])
      expect((await documentsNow()).map(({ filename }) => filename)).toEqual(['S-101_D.pdf', 'S-101_E.pdf'])
    })

    it('says which copies of a project are behind, with one look into each folder and no file opened', async () => {
      const { documentId, program } = await filed()
      const [protocol] = await keep(ANNA, '/server/2024_017 Lindengasse/Protokoll 14.pdf')
      await keep(ANNA, '/server/2024_017 Lindengasse/Pläne/S-101_C.pdf')
      const looks = program.answered.length
      program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'Die Tür T04 wird als EI2 90-C ausgeführt, die Tür T05 bleibt.', '2026-12-22T08:00:00.000Z')
      expect(await newer(ANNA)).toEqual([{ documentId: protocol.documentId, name: 'Protokoll 14.pdf', path: '/server/2024_017 Lindengasse/Protokoll 14.pdf', modified: '2026-12-22T08:00:00.000Z', isNextIndex: false }])
      expect(program.answered.slice(looks).map(({ name }) => name)).toEqual(['list', 'list'])
      expect(await newer(BEN)).toEqual([])
      await execute(sql`UPDATE documents SET screening_outcome = 'clean', screened_hash = content_hash WHERE project_id = ${projectId}`)
      expect(await newer(BEN)).toHaveLength(1)
      program.before = async () => ({ outcome: 'failed', error: { code: 'timeout', message: 'late' } })
      expect(await newer(ANNA)).toEqual([])
      program.before = async () => undefined
      program.disk.delete(IN_PLANS)
      expect((await newer(ANNA)).some((one) => one.documentId === documentId)).toBe(false)
      access.strangers.add(BEN.userId)
      await expect(newer(BEN)).rejects.toThrow(NotFoundError)
    })

    it('says of a place its file left which document was copied from there', async () => {
      const { documentId, move } = await filed()
      move(`${LINDENGASSE}/Alt/S-101_D.pdf`)
      const { files } = (await service.browseServer(ANNA, projectId, { how: 'read', paths: [SECTION] })) as { files: { problem?: string; in_project?: InProject }[] }
      expect(files).toMatchObject([{ problem: 'not_found', in_project: { document_id: documentId } }])
    })

    it('says a file is gone, and offers nothing that is older', async () => {
      const { documentId, move } = await filed()
      move(`${LINDENGASSE}/Alt/S-101_D.pdf`, 'Vorabzug', '2026-01-10T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ standing: { state: 'gone', likely: null } })
    })

    it('goes by content: a new date is no new state, one that came from elsewhere is neither newer nor older, and a state uploaded by hand is known', async () => {
      const { documentId, program } = await filed()
      program.write(IN_PLANS, 'Schnitt A-A, Index D', '2026-12-05T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ origin: { modified: '2026-12-05T08:00:00.000Z' }, standing: { state: 'same' } })
      program.write(IN_PLANS, 'Schnitt A-A, Index C', '2026-10-01T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ standing: { state: 'differs', modified: '2026-10-01T08:00:00.000Z' } })
      program.write(IN_PLANS, 'Schnitt A-A, Index E', '2026-12-22T08:00:00.000Z')
      expect(await now(documentId)).toMatchObject({ standing: { state: 'newer', modified: '2026-12-22T08:00:00.000Z' } })
      const { uploadDocument } = await import('@/lib/documents/shelf-upload')
      const folderId = await folderOf(documentId)
      const byHand = (text: string) =>
        withTenant({ organizationId: ORG, userId: ANNA.userId }, () => uploadDocument(ANNA, { projectId, file: new File([text], 'S-101_D.pdf', { type: 'application/pdf' }), folderId, onConflict: { replaces: documentId } }, REQUEST()))
      await byHand('Schnitt A-A, Index E')
      expect(await now(documentId)).toMatchObject({ origin: { modified: '2026-12-22T08:00:00.000Z' }, standing: { state: 'same' } })
      await byHand('Schnitt A-A, Index F')
      expect(await now(documentId)).toMatchObject({ standing: { state: 'behind' } })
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
      const { entries } = (await service.browseServer(ANNA, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Protokolle' })) as { entries: { path: string; in_project?: InProject }[] }
      expect(entries).toMatchObject([{ in_project: { document_id: documentId, newer: false } }])
      program.folders = [{ name: 'Projekte', saves: false, problem: null }]
      await program.once({ free: 0 })
      expect(await reasonOf(save('/server/2024_017 Lindengasse'))).toBe('saving_not_allowed')
    })

    it('is in the audit log before the server hears of it and again with its end', async () => {
      const { program } = await linked()
      const documentId = await document()
      const save = (signal?: AbortSignal) => service.saveToServer(ANNA, projectId, { documentId, path: '/server/2024_017 Lindengasse/Neu' }, new Request('https://office.test/api', { signal }))
      const told = () => recordAuditEvent.mock.calls.map(([{ action, metadata }]) => ({ action, ...metadata })).filter(({ action }) => action.startsWith('file_server.save'))
      const about = { projectId, folder: `${LINDENGASSE}/Neu`, filename: 'S-101_D.pdf', fileSize: 20 }
      const started = { action: 'file_server.save_started', ...about }
      let toldFirst: unknown[] = []
      program.before = async ({ name }) => void (name === 'save' && (toldFirst = told()))
      await save()
      expect(toldFirst).toEqual([started])
      expect(told()).toEqual([started, { action: 'file_server.save_ended', ...about, outcome: 'saved' }])
      await refusalOf(save())
      expect(told().at(-1)).toMatchObject({ action: 'file_server.save_ended', outcome: 'exists' })

      program.disk.delete(`${LINDENGASSE}/Neu/S-101_D.pdf`)
      const leaving = new AbortController()
      const takenBack = Promise.withResolvers<void>()
      program.before = async (call) => {
        if (call.name !== 'save') return
        const outcome = await program.outcomeOf(call)
        leaving.abort()
        await takenBack.promise
        return outcome
      }
      await refusalOf(save(leaving.signal))
      expect(await waitingCalls()).toBe(0)
      takenBack.resolve()
      expect(told().at(-1)).toMatchObject({ action: 'file_server.save_ended', outcome: 'save_unsettled' })

      program.disk.delete(`${LINDENGASSE}/Neu/S-101_D.pdf`)
      program.before = async () => undefined
      recordAuditEvent.mockRejectedValueOnce(new Error('no audit log'))
      await expect(save()).rejects.toThrow('no audit log')
      expect(program.disk.has(`${LINDENGASSE}/Neu/S-101_D.pdf`)).toBe(false)
    })

    it('is not tried a second time when its answer is lost', async () => {
      const { program } = await linked()
      const documentId = await document()
      await program.stop()
      const saving = refusalOf(service.saveToServer(ANNA, projectId, { documentId, path: '/server/2024_017 Lindengasse/Neu' }, REQUEST()))
      const again = new FakeProgram(send)
      again.token = program.token
      await vi.waitFor(async () => expect((await again.once()).calls).toHaveLength(1))
      await givenASecondAgo()
      expect((await again.once()).calls).toEqual([])
      expect((await saving).message).toContain('before you save it again')
    })
  })

  describe('between offices', () => {
    it('no office sees another’s server, links or calls', async () => {
      const { serverId } = await linked()
      const other = { ...ADMIN, organizationId: `${ORG}_other` }
      expect((await connection.listFileServers(other)).servers).toEqual([])
      expect((await refusalOf(connection.disconnectFileServer(other, serverId))).status).toBe(404)
      expect((await refusalOf(connection.removeFileServer(other, serverId))).status).toBe(404)
      expect(await reasonOf(service.browseServer(other, projectId, { how: 'list', path: '/server/' }))).toBe('no_linked_folder')
      const theirs = await newProject('Fremd', other.organizationId)
      expect((await refusalOf(connection.linkFolder(other, theirs, { serverId, folder: LINDENGASSE }))).status).toBe(404)
      await expect(execute(sql`INSERT INTO file_server_links (project_id, server_id, folder, name, organization_id, linked_by) VALUES (${theirs}, ${serverId}, 'Projekte', 'Projekte', ${other.organizationId}, 'x')`, other.organizationId)).rejects.toThrow()
    })
  })

  it('sweeps calls nobody came back for, codes and holds that ran out', async () => {
    const { program } = await linked()
    await program.stop()
    await connection.createConnectCode(ADMIN)
    await execute(sql`INSERT INTO file_server_calls (server_id, organization_id, asked_by, question_id, tool, arguments, deadline_at) SELECT id, organization_id, 'x', gen_random_uuid(), 'list', '{}', now() - interval '3 minutes' FROM file_servers`)
    await execute(sql`INSERT INTO file_server_calls (server_id, organization_id, asked_by, question_id, tool, arguments, deadline_at) SELECT id, organization_id, 'x', gen_random_uuid(), 'list', '{}', now() + interval '1 minute' FROM file_servers`)
    await execute(sql`UPDATE file_server_codes SET expires_at = now() - interval '1 minute'`)
    await calls.sweepAbandoned(new Date())
    expect(await waitingCalls()).toBe(1)
    expect(await execute(sql`SELECT * FROM file_server_codes`)).toEqual([])
  })
})
