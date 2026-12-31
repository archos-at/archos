import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { KeptFile } from '@/lib/file-server/wire'
import { FakeProgram, type Send } from '@/lib/file-server/testing/program'
import { storedFiles } from '@/lib/file-server/testing/stored-files'

export const access = vi.hoisted(() => ({ closed: false, strangers: new Set<string>(), unseen: new Set<string>() }))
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
export const limits = vi.hoisted(() => ({ on: false }))
vi.mock('@/lib/limits/enforce', async (original) => {
  const real = await original<typeof import('@/lib/limits/enforce')>()
  return { ...real, enforceLimit: async (...asked: Parameters<typeof real.enforceLimit>) => (limits.on ? real.enforceLimit(...asked) : undefined) }
})
export const memberships = vi.hoisted(() => new Map<string, object>())
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: async ({ userId }: { userId: string }) => memberships.get(userId) ?? null }))
export const store = vi.hoisted(() => ({ files: null as unknown }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<object>()), get files() { return store.files } }))
vi.mock('@/lib/files/declaration', async (original) => ({ ...(await original<object>()), declareDocuments: async () => undefined }))
vi.mock('@/lib/authz/folder-access', async (original) => ({ ...(await original<object>()), clearanceOf: async () => ({ levels: {}, seesEverything: true }) }))
export const recordAuditEvent = vi.hoisted(() => vi.fn(async (_event: { action: string; metadata?: Record<string, unknown> }) => undefined))
vi.mock('@/lib/audit/service', async (original) => ({ ...(await original<object>()), recordAuditEvent, recordAuditEventOrThrow: recordAuditEvent, recordAuditEventAfterCommit: () => undefined }))

export const background = vi.hoisted(() => ({ on: false }))
vi.mock('@/lib/file-server/recognise', async (original) => {
  const real = await original<typeof import('@/lib/file-server/recognise')>()
  return { ...real, lookSoon: (...asked: Parameters<typeof real.lookSoon>) => (background.on ? real.lookSoon(...asked) : undefined) }
})
vi.mock('@/lib/upload-screening/quarantine-reviewers', async (original) => ({
  ...(await original<object>()),
  maySeeHeld: async ({ userId }: { userId: string }, { createdBy }: { createdBy: string }) => userId === createdBy,
  shelfReaderFor: async ({ userId }: { userId: string }) => (userId === 'user_admin' ? { kind: 'reviewer' } : { kind: 'member', userId }),
}))
export const openInstaller = vi.hoisted(() => vi.fn())
export const latestVersion = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null))
export const currentOffer = vi.hoisted(() => vi.fn(async (): Promise<import('@/lib/file-server/wire').FileServerOffer> => ({ installers: [], containerImage: null })))
vi.mock('@/lib/file-server/release', async (original) => ({ ...(await original<object>()), openInstaller, latestVersion, currentOffer }))
vi.mock('@/lib/sharing/directory', async (original) => ({
  ...(await original<object>()),
  resolvePeople: async (_office: string, asked: readonly string[]) => new Map(asked.filter((userId) => userId === 'user_admin' || userId === 'user_anna').map((userId) => [userId, { userId, name: userId === 'user_admin' ? 'Paula Berger' : 'Anna Huber', email: null, profilePictureUrl: null }])),
}))

vi.mock('@/lib/organizations/members-holding', () => ({ activeMembersHolding: async () => ['user_admin', 'user_paul'] }))

export const ORG = `org_file_server_${Date.now()}`
export const REQUEST = () => new Request('https://office.test/api')
export const sessionOf = (userId: string, over: Partial<AuthorizedSession> = {}): AuthorizedSession => ({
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
export const ADMIN = sessionOf('user_admin', { permissions: ['org:settings:manage'] })
export const ANNA = sessionOf('user_anna')
export const BEN = sessionOf('user_ben')
export const LINDENGASSE = 'Projekte/2024_017 Lindengasse'
export const SECTION = '/server/2024_017 Lindengasse/Pläne/S-101_D.pdf'

export const refusalOf = async (asked: Promise<unknown>): Promise<ApiError> => {
  const error = await asked.then(
    () => null,
    (thrown: unknown) => thrown
  )
  if (!(error instanceof ApiError)) throw new Error(`expected a refusal, got ${String(error)}`)
  return error
}
export const reasonOf = async (asked: Promise<unknown>) => ((await refusalOf(asked)).details as { reason?: string } | undefined)?.reason

/** Every operation as a request of the person it is given: inside their office. */
export const asRequests = <Service extends object>(service: Service, inOffice: (session: AuthorizedSession, run: () => Promise<unknown>) => Promise<unknown>): Service =>
  new Proxy(service, {
    get: (target, name) => {
      const operation = Reflect.get(target, name) as (session: AuthorizedSession, ...rest: unknown[]) => Promise<unknown>
      return (session: AuthorizedSession, ...rest: unknown[]) => inOffice(session, () => operation(session, ...rest))
    },
  })

export let service: typeof import('@/lib/file-server/service')
export let connection: typeof import('@/lib/file-server/connection-service')
export let calls: typeof import('@/lib/file-server/call-repository')
export let withTenant: typeof import('@/lib/db/tenant-context').withTenant
export let db: ReturnType<typeof import('@/lib/db').getDb>
export let send: Send
export let projectId = ''
export let stored = storedFiles()
export const programs: FakeProgram[] = []

export const execute = async <T>(query: ReturnType<typeof sql>, organizationId = ORG): Promise<T[]> =>
  [...((await withTenant({ organizationId, userId: ANNA.userId }, () => db.execute(query))) as unknown as T[])]

export async function newProject(name: string, organizationId = ORG): Promise<string> {
  const [{ id }] = await execute<{ id: string }>(
    sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${organizationId}, ${name}, ${ADMIN.userId}, ${`c_${randomUUID()}`}) RETURNING id`,
    organizationId
  )
  return id
}

export async function connected(machine?: string): Promise<{ program: FakeProgram; serverId: string }> {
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

export async function linked(machine?: string, prepare: (program: FakeProgram) => void = () => undefined) {
  const server = await connected(machine)
  prepare(server.program)
  await connection.linkFolder(ADMIN, projectId, { serverId: server.serverId, folder: LINDENGASSE })
  return server
}

export const keep = async (session: AuthorizedSession, ...paths: string[]): Promise<KeptFile[]> => (await service.keepServerFiles(session, projectId, { paths }, REQUEST())).files
export const keepIn = async (folderId: string | null, ...paths: string[]): Promise<KeptFile[]> => (await service.keepServerFiles(ANNA, projectId, { paths, folderId }, REQUEST())).files
export const foldersNow = async () => (await execute<{ id: string; name: string; parent_id: string | null }>(sql`SELECT id, name, parent_id FROM project_folders WHERE project_id = ${projectId} ORDER BY name`))
export const folderOf = async (documentId: string | null) => (await execute<{ folder_id: string | null }>(sql`SELECT folder_id FROM documents WHERE id = ${documentId}`))[0].folder_id
export async function newFolder(name: string, parentId: string | null = null): Promise<string> {
  const { ensureProjectFolderPaths } = await import('@/lib/projects/folder-service')
  const made = await withTenant({ organizationId: ORG, userId: ANNA.userId }, () => ensureProjectFolderPaths({ projectId, parentId, paths: [name] }, ANNA))
  if (!made.ok) throw new Error('no folder was made')
  return made.folderIdByPath[name]
}
export const waitingCalls = async () => Number((await execute<{ count: string }>(sql`SELECT count(*) FROM file_server_calls`))[0].count)
export const documentsNow = () => execute<{ id: string; filename: string; origin_path: string }>(sql`SELECT id, filename, origin_path FROM documents WHERE project_id = ${projectId} ORDER BY filename`)

export const PLAN = 'Schnitt A-A, Index D'
export const IN_PLANS = `${LINDENGASSE}/Pläne/S-101_D.pdf`
export const originNow = async (session: AuthorizedSession, documentId: string, signal?: AbortSignal) =>
  withTenant({ organizationId: ORG, userId: session.userId }, async () => (await import('@/lib/file-server/server-origin')).originNow(session, documentId, signal))

export async function uploaded(name = 'S-101_D.pdf', text = PLAN, over: object = {}): Promise<string> {
  const { uploadDocument } = await import('@/lib/documents/shelf-upload')
  const { documentId } = await withTenant({ organizationId: ORG, userId: ANNA.userId }, () =>
    uploadDocument(ANNA, { projectId, file: new File([text], name, { type: 'application/pdf' }), folderId: null, onConflict: 'keep_both', ...over }, REQUEST())
  )
  await execute(sql`UPDATE documents SET screening_outcome = 'clean', screened_hash = content_hash WHERE id = ${documentId}`)
  return documentId
}
export const allChecked = () => execute(sql`UPDATE documents SET screening_outcome = 'clean', screened_hash = content_hash`)
export const newer = (session: AuthorizedSession) => service.newerOnServer(session, projectId)
export const linksOf = (documentId: string) => execute<{ path: string; kept_by: string }>(sql`SELECT path, kept_by FROM file_server_kept_files WHERE document_id = ${documentId} ORDER BY kept_at`)

export function useOffice(url: string | undefined): void {
  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    vi.stubEnv('REQUIRE_AUTH', 'true')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    const inOffice = ({ organizationId, userId }: AuthorizedSession, run: () => Promise<unknown>) => withTenant({ organizationId, userId }, run)
    service = asRequests(await import('@/lib/file-server/service'), inOffice)
    connection = asRequests(await import('@/lib/file-server/connection-service'), inOffice)
    calls = await import('@/lib/file-server/call-repository')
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
}
