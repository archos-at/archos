/**
 * @vitest-environment node
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./dispatch', async (importOriginal) => ({ ...(await importOriginal<typeof import('./dispatch')>()), callOperation: vi.fn() }))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn(), recordCapabilityMissing: vi.fn() }))
vi.mock('./script-run-skills', () => ({ RUN_SKILLS_ROOT: '/workspace/skills/', skillsForRun: vi.fn(async () => ({ files: [], skills: [], leftOut: {} })) }))
vi.mock('./script-run-design', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./script-run-design')>()),
  designForRun: vi.fn(async () => ({ files: [], name: null, revision: null, leftOut: null })),
}))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/authz/projects', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/authz/projects')>()), requireProjectAccess: vi.fn(async () => ({ role: 'project-editor' })) }))
vi.mock('@/lib/file-server/service', () => ({
  browseServer: vi.fn(async (_session: unknown, _project: string, { how, path, paths }: { how: string; path?: string; paths?: string[] }) => officeAnswer(how, paths ?? (path ? [path] : []))),
  linkedFolders: vi.fn(async () => []),
  stageServerFile: vi.fn(),
  keepServerFiles: vi.fn(),
  manyInOneGo: vi.fn(async () => null),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { browseServer, keepServerFiles } from '@/lib/file-server/service'
import { callOperation } from './dispatch'
import type { AgentPrincipal } from './principal'
import { HOW_TO_ANSWER, WHAT_TO_KEEP } from './print'
import { runScript } from './script-run'
import { OFFICE_FOLDER, PROMISE, SCAN, TEXT, officeAnswer } from './testing/office-server'
import { scriptRunner } from './testing/script-runner'

const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const FILED = '7a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c'

const session: AuthorizedSession = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: ['project:documents:write'],
  featureFlags: ['file-server'],
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', door: 'office', session, clientId: 'client_1', scopes: [] } as AgentPrincipal

const RESEARCH = `export default async ({ projectId, folder }) => {
  const listed = await tools.files_browse({ projectId, how: 'list', path: folder })
  const found = await tools.files_browse({ projectId, how: 'grep', path: folder, pattern: 'floor' })
  const paths = [...found.files, ...found.without_text.paths.map((path) => ({ path }))].map(({ path }) => path)
  const read = await tools.files_browse({ projectId, how: 'read', paths })
  const rests = read.files.filter(({ text }) => text.length > 0)
  const kept = await tools.document_upload({ as: 'server', id: projectId, paths: rests.map(({ path }) => path), idempotencyKey: 'keep-1' })
  return {
    folders: listed.entries.filter(({ kind }) => kind === 'folder').length,
    says: rests.flatMap(({ text }) => text.map(({ text }) => text)),
    toLookAt: read.files.filter(({ problem }) => problem === 'no_text').map(({ path }) => path),
    kept: kept.files,
  }
}`

let runner: Awaited<ReturnType<typeof scriptRunner>>

beforeAll(async () => {
  runner = await scriptRunner()
})
afterAll(() => runner.close())
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CODE_RUNNER_URL', runner.url)
  vi.mocked(keepServerFiles).mockImplementation(async (_session, _project, { paths }) => ({
    files: paths.map((path) => ({ path, status: 'kept', documentId: FILED, name: path.slice(path.lastIndexOf('/') + 1) })),
  }))
  vi.mocked(callOperation).mockImplementation(async (op, input) => {
    expect(op.name).toBe('server-files-keep')
    const body = await keepServerFiles(session, String(input.params?.id), input.body as { paths: string[] }, new Request('http://workspace.test'))
    return { status: 200, ok: true, body }
  })
})
afterEach(() => vi.unstubAllEnvs())

describe('one script over the office’s server', () => {
  it('lists, finds, reads and keeps what the answer rests on', async () => {
    const result = await runScript({ principal: outside, mode: 'discovery' } as never, { source: RESEARCH, input: { projectId: PROJECT, folder: OFFICE_FOLDER } })

    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({
      status: 'ok',
      value: {
        folders: 1,
        says: ['The floor above the ground level carries 5.0 kN/m².'],
        toLookAt: [SCAN],
        kept: [{ path: PROMISE, status: 'kept', documentId: FILED, name: 'Load promise.pdf' }],
      },
      calls: [{ operation: 'files-browse', ok: true }, { operation: 'files-browse', ok: true }, { operation: 'files-browse', ok: true }, { operation: 'document-upload', ok: true }],
    })
    expect(vi.mocked(browseServer).mock.calls.map(([, project, { how }]) => [project, how])).toEqual([
      [PROJECT, 'list'],
      [PROJECT, 'grep'],
      [PROJECT, 'read'],
    ])
  })

  it('throws the server’s reason into the script, which can go on without it', async () => {
    const source = `export default async ({ projectId }) => tools.files_browse({ projectId, how: 'read', paths: ['/project/Report.pdf'] }).catch((error) => ({ refused: error.message }))`

    const result = await runScript({ principal: outside, mode: 'discovery' } as never, { source, input: { projectId: PROJECT } })

    expect(result.structuredContent).toMatchObject({ status: 'ok', value: { refused: expect.stringContaining('each path under /server/') } })
  })

  const printed = async (source: string) => {
    const result = await runScript({ principal: outside, mode: 'discovery' } as never, { source, input: { projectId: PROJECT, folder: OFFICE_FOLDER } })
    return (result.content[0] as { text: string }).text
  }

  it('prints what it returns as the call itself would, once, and names what came back empty', async () => {
    const text = await printed(`export default async ({ projectId, folder }) => {
      const hits = await tools.files_browse({ projectId, how: 'grep', path: folder, pattern: 'floor', output_mode: 'content' })
      return { hits: hits.files, minutes: [], reason: undefined, scans: [folder + '/Site/Report 1.pdf', folder + '/Site/Report 2.pdf'] }
    }`)
    expect(text).toContain(`scans:\n"${OFFICE_FOLDER}/Site/": "Report 1.pdf", "Report 2.pdf"`)
    expect(text).toContain(`> p. 3: ${TEXT}`)
    expect(text).toContain('Empty: minutes.')
    expect(text.split(TEXT)).toHaveLength(2)
    expect(text).toContain(WHAT_TO_KEEP)
    expect(text).toContain(HOW_TO_ANSWER)
  })

  it('prints a whole answer once', async () => {
    const text = await printed(`export default async ({ projectId, folder }) => ({ read: await tools.files_browse({ projectId, how: 'read', paths: ['${PROMISE}'] }) })`)
    expect(text.split(TEXT)).toHaveLength(2)
  })

  it('prints a list of answers one after the other, each as its call prints it', async () => {
    const text = await printed(`export default ({ projectId, folder }) => Promise.all(['grep', 'list'].map((how) => tools.files_browse({ projectId, how, path: folder, pattern: how === 'grep' ? 'floor' : undefined, output_mode: how === 'grep' ? 'content' : undefined })))`)
    expect(text).toContain('\n1.result:\n> 1 file holds it. 41 files searched.')
    expect(text).toContain('\n2.result:\n> 2 entries.')
    expect(text.split(TEXT)).toHaveLength(2)
  })

  it('prints what settled, and what was refused, without the wrapping', async () => {
    const text = await printed(`export default ({ projectId, folder }) => Promise.allSettled([
      tools.files_browse({ projectId, how: 'grep', path: folder, pattern: 'floor', output_mode: 'content' }),
      tools.files_browse({ projectId, how: 'read', paths: ['/project/Report.pdf'] }),
    ])`)
    expect(text).toContain('\n1.result:\n> 1 file holds it.')
    expect(text).toContain('refused')
    expect(text).not.toContain('fulfilled')
  })

  it('no longer says what to keep once something was kept', async () => {
    const text = await printed(RESEARCH)
    expect(text).not.toContain(WHAT_TO_KEEP)
    expect(text).toContain(HOW_TO_ANSWER)
  })
})
