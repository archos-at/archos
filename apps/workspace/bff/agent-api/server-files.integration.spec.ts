/**
 * @vitest-environment node
 *
 * One script over an office’s server, from the door to the documents in the project: the real door,
 * dispatcher, routes and services against a REAL Postgres, and a program that answers from memory:
 *
 *   scripts/rls-test-db.sh --only bff/agent-api/server-files.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FakeProgram, type Send } from '@/lib/file-server/testing/program'
import { storedFiles } from '@/lib/file-server/testing/stored-files'
import type { AgentPrincipal } from './principal'
import { scriptRunner } from './testing/script-runner'

vi.mock('next/server', async (original) => ({ ...(await original<object>()), connection: async () => undefined }))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn(), recordCapabilityMissing: vi.fn() }))
vi.mock('./script-run-skills', () => ({ RUN_SKILLS_ROOT: '/workspace/skills/', skillsForRun: vi.fn(async () => ({ files: [], skills: [], leftOut: {} })) }))
vi.mock('./script-run-design', async (original) => ({ ...(await original<object>()), designForRun: vi.fn(async () => ({ files: [], name: null, revision: null, leftOut: null })) }))
vi.mock('@/lib/authz/projects', async (original) => ({
  ...(await original<object>()),
  requireProjectAccess: vi.fn(async () => ({ role: 'project-editor', closed: false, readsBecauseClosed: false })),
}))
vi.mock('@/lib/projects/service', async (original) => ({ ...(await original<object>()), listChatProjectsAmong: async (_session: unknown, ids: readonly string[]) => ids.map((id) => ({ id })) }))
vi.mock('@/lib/limits/enforce', async (original) => ({ ...(await original<object>()), enforceLimit: async () => undefined }))
const memberships = vi.hoisted(() => new Map<string, object>())
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: async ({ userId }: { userId: string }) => memberships.get(userId) ?? null }))
const store = vi.hoisted(() => ({ files: null as unknown }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<object>()), get files() { return store.files } }))
vi.mock('@/lib/files/declaration', async (original) => ({ ...(await original<object>()), declareDocuments: async () => undefined }))
vi.mock('@/lib/authz/folder-access', async (original) => ({ ...(await original<object>()), clearanceOf: async () => ({ levels: {}, seesEverything: true }) }))
vi.mock('@/lib/audit/service', async (original) => ({ ...(await original<object>()), recordAuditEvent: vi.fn(async () => undefined), recordAuditEventOrThrow: vi.fn(async () => undefined), recordAuditEventAfterCommit: () => undefined }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_server_door_${Date.now()}`
const FOLDER = 'Projects/2019 School'
const LETTER = '/server/2019 School/Letters/Load promise.txt'
const SAYS = 'The floor above the ground level carries 5.0 kN/m².'

const sessionOf = (userId: string, over: Partial<AuthorizedSession> = {}): AuthorizedSession => ({
  userId,
  email: `${userId}@office.example`,
  name: null,
  organizationName: 'Berger Architekten',
  accessToken: '',
  organizationId: ORG,
  organizationMembershipId: `om_${userId}`,
  role: 'member',
  permissions: ['project:documents:write'],
  featureFlags: ['file-server'],
  ...over,
})
const ADMIN = sessionOf('user_admin', { permissions: ['org:settings:manage'] })
const ANNA = sessionOf('user_anna')
const outside = { actor: 'external_agent', credential: 'person', door: 'office', session: ANNA, clientId: 'client_1', scopes: [] } as unknown as AgentPrincipal

const RESEARCH = `export default async ({ projectId }) => {
  const mounts = await tools.files_browse({ projectId, how: 'list', path: '/server/' })
  const [{ path: folder }] = mounts.folders
  const listed = await tools.files_browse({ projectId, how: 'list', path: folder })
  const found = await tools.files_browse({ projectId, how: 'grep', path: folder, pattern: 'floor' })
  const read = await tools.files_browse({ projectId, how: 'read', paths: found.files.map(({ path }) => path) })
  const paths = read.files.map(({ path }) => path)
  const kept = await tools.document_upload({ as: 'server', id: projectId, paths, idempotencyKey: 'keep-1' })
  const again = await tools.document_upload({ as: 'server', id: projectId, paths, idempotencyKey: 'keep-2' })
  return {
    entries: listed.entries.map(({ path }) => path),
    says: read.files.flatMap(({ text }) => text.map(({ text }) => text)),
    kept: kept.files,
    again: again.files,
  }
}`

describe('the suite of the office’s server at the door is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (process.env.RLS_SUITE_REQUIRED) expect(url).toBeTruthy()
  })
})

describe.skipIf(!url)('the office’s server at the door, against Postgres', () => {
  let runner: Awaited<ReturnType<typeof scriptRunner>>
  let runScript: typeof import('./script-run').runScript
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let program: FakeProgram
  let projectId = ''
  let stored = storedFiles()

  const inOffice = <T>({ organizationId, userId }: AuthorizedSession, run: () => Promise<T>): Promise<T> => withTenant({ organizationId, userId }, run)
  const execute = async <T>(query: ReturnType<typeof sql>): Promise<T[]> => [...((await inOffice(ANNA, () => db.execute(query))) as unknown as T[])]

  beforeAll(async () => {
    runner = await scriptRunner()
    vi.stubEnv('CODE_RUNNER_URL', runner.url)
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    vi.stubEnv('REQUIRE_AUTH', 'true')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    runScript = (await import('./script-run')).runScript
  })

  beforeEach(async () => {
    memberships.set(ADMIN.userId, ADMIN)
    stored = storedFiles()
    store.files = stored.files
    const [{ id }] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'School', ${ADMIN.userId}, ${`c_${randomUUID()}`}) RETURNING id`,
    )
    projectId = id
    program = new FakeProgram(await programLine(), 'OFFICE-NAS')
    program.folders = [{ name: 'Projects', saves: false, problem: null }]
    program.write(`${FOLDER}/Letters/Load promise.txt`, SAYS).write(`${FOLDER}/Minutes.txt`, 'Nothing about loads.')
    const connection = await import('@/lib/file-server/connection-service')
    const { code } = await inOffice(ADMIN, () => connection.createConnectCode(ADMIN))
    expect((await program.connect(code)).status).toBe(200)
    program.start()
    const { servers } = await inOffice(ADMIN, () => connection.listFileServers(ADMIN))
    await inOffice(ADMIN, () => connection.linkFolder(ADMIN, projectId, { serverId: servers[0].id, folder: FOLDER }))
  })

  afterEach(async () => {
    await program.stop()
    for (const table of ['file_servers', 'file_server_codes', 'file_server_keeps', 'projects']) await execute(sql`DELETE FROM ${sql.identifier(table)}`)
  })

  afterAll(() => {
    runner.close()
    vi.unstubAllEnvs()
  })

  it('takes a question back from the server when the agent ends its request', async () => {
    const { createAgentDoorHandler } = await import('./mcp-server')
    const held: (() => void)[] = []
    program.before = () => new Promise((resolve) => held.push(resolve))
    const call = (name: string, args: unknown, signal: AbortSignal) =>
      createAgentDoorHandler(() => undefined).fetch(
        new Request('https://app.example.test/api/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
          signal,
        }),
        { authInfo: { token: '', clientId: 'client_1', scopes: [], extra: { principal: outside } } },
      )
    const waiting = async () => (await execute(sql`SELECT id FROM file_server_calls`)).length
    const browse = { projectId, how: 'list', path: '/server/2019 School' }
    const source = `export default async (input) => tools.files_browse(input)`
    for (const [tool, args] of [['read-operation', { name: 'files-browse', input: browse }], ['script-read', { source, input: browse }]] as const) {
      const leaving = new AbortController()
      const asked = Promise.resolve(call(tool, args, leaving.signal)).catch(() => null)
      await vi.waitFor(async () => expect(await waiting()).toBe(1))
      leaving.abort()
      await vi.waitFor(async () => expect(await waiting()).toBe(0), { timeout: 5_000 })
      await asked
    }
    for (const letGo of held) letGo()
  })

  it('answers an ordinary search after three seconds when the server is still at it, and takes the question back', async () => {
    const { askedBeside, withServerBeside } = await import('./server-beside')
    let letGo: () => void = () => undefined
    program.before = () => new Promise((resolve) => (letGo = () => resolve(undefined)))
    const asking = askedBeside({ principal: outside }, 'files-browse', { how: 'grep', pattern: 'floor', projectId })
    const { content, isError } = await withServerBeside({ content: [{ type: 'text', text: 'No hits.' }] }, asking, { principal: outside })
    expect(isError).toBeUndefined()
    expect(JSON.stringify(content)).toContain('was not searched in time')
    expect(await execute(sql`SELECT id FROM file_server_calls`)).toEqual([])
    letGo()
  })

  it('lists, finds, reads and keeps in one script, and keeps nothing twice', async () => {
    const result = await runScript({ principal: outside, mode: 'discovery' } as never, { source: RESEARCH, input: { projectId } })

    expect(result.structuredContent).toMatchObject({
      status: 'ok',
      value: {
        entries: ['/server/2019 School/Letters', '/server/2019 School/Minutes.txt'],
        says: [SAYS],
        kept: [{ path: LETTER, status: 'kept', name: 'Load promise.txt', documentId: expect.any(String) }],
        again: [{ path: LETTER, status: 'already_there' }],
      },
    })
    const { kept } = (result.structuredContent as { value: { kept: { documentId: string }[] } }).value
    expect(await execute(sql`SELECT id, filename, created_by FROM documents WHERE project_id = ${projectId}`)).toMatchObject([{ id: kept[0].documentId, filename: 'Load promise.txt' }])
  })

  it('fills a project only after the person’s yes, however the files are split over calls', async () => {
    const names = Array.from({ length: 12 }, (_, index) => `Plan ${index + 1}.txt`)
    for (const name of names) program.write(`${FOLDER}/${name}`, name)
    const paths = names.map((name) => `/server/2019 School/${name}`)
    const keep = async (some: string[], confirmed?: true) => {
      const source = `export default async ({ input }) => (await tools.document_upload(input).catch((error) => ({ refused: error.message })))`
      const input = { as: 'server', id: projectId, paths: some, idempotencyKey: randomUUID(), ...(confirmed && { confirmed }) }
      const { structuredContent } = await runScript({ principal: outside, mode: 'discovery' } as never, { source, input: { input } })
      return (structuredContent as { value: { files?: unknown[]; refused?: string } }).value
    }
    const filed = async () => (await execute(sql`SELECT id FROM documents WHERE project_id = ${projectId}`)).length

    expect((await keep(paths)).refused).toContain('that would be 12 files at once')
    expect(await filed()).toBe(0)
    expect((await keep(paths.slice(0, 6))).files).toHaveLength(6)
    expect((await keep(paths.slice(6))).refused).toContain('that would be 12 files at once')
    expect((await keep(paths.slice(6), true)).files).toHaveLength(6)
    expect(await filed()).toBe(12)
  })

  it('brings a file for a look, which the look then finds under the name it was given', async () => {
    program.write(`${FOLDER}/Permit.pdf`, '%PDF-1.4 a scan')
    const [{ stagedForLook }, { callOperation }, { findBackendOperation }, { findOperation }] = await Promise.all([
      import('./server-files'),
      import('./dispatch'),
      import('./backend-operations'),
      import('./catalog'),
    ])
    const staged = await stagedForLook({ op: findBackendOperation('document-look')!, principal: outside, named: projectId }, { document: '/server/2019 School/Permit.pdf', page: 1 })
    if ('refused' in staged) throw new Error(JSON.stringify(staged.refused))
    expect(staged.input).toMatchObject({ page: 1, run_file_name: '/server/2019 School/Permit.pdf' })
    const drawn = await callOperation(findOperation('run-file-rendition-get')!, { params: { id: staged.input.run_file as string } }, ANNA)
    expect(drawn).toMatchObject({ status: 200, body: { contentType: 'application/pdf' } })
  })
})

async function programLine(): Promise<Send> {
  const routes = {
    connection: await import('@/app/api/file-server/connection/route'),
    sync: await import('@/app/api/file-server/sync/route'),
    result: await import('@/app/api/file-server/calls/[callId]/result/route'),
    file: await import('@/app/api/file-server/calls/[callId]/file/route'),
  }
  return async (method, path, init = {}) => {
    const [, kind, callId, part] = path.split('/')
    const called = kind === 'calls' ? (part === 'result' ? routes.result : routes.file) : kind === 'sync' ? routes.sync : routes.connection
    const route = called as unknown as Record<string, (request: Request, context: object) => Promise<Response>>
    return route[method](new Request(`https://office.test/api/file-server${path}`, { method, ...init }), { params: Promise.resolve({ callId }) })
  }
}
