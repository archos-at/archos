/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/projects/service', async (original) => ({ ...(await original<object>()), listChatProjectsAmong: vi.fn() }))
vi.mock('@/lib/authz/projects', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/authz/projects')>()), requireProjectAccess: vi.fn() }))
vi.mock('@/lib/file-server/service', async (original) => ({ ...(await original<object>()), linkedFolders: vi.fn(), browseServer: vi.fn() }))
const gate = vi.hoisted(() => ({ beforeRead: vi.fn(async (): Promise<string | null> => null) }))
vi.mock('./read-gate', () => ({ readGateFor: () => gate, backendReadShape: (op: object) => op }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { BadRequestError, ServiceUnavailableError } from '@/lib/api/errors'
import { browseServer, linkedFolders } from '@/lib/file-server/service'
import { listChatProjectsAmong } from '@/lib/projects/service'
import { callText } from './call-text'
import { callOperationTool } from './discovery-call'
import type { AgentPrincipal } from './principal'
import { askedBeside, withServerBeside } from './server-beside'
import { serverRecipe } from './server-recipe'
import { OFFICE_FOLDER, PROMISE, TEXT, linkedFolder, officeAnswer, serverAway } from './testing/office-server'

const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const OTHER = '3f2b8c1e-5d47-4a90-8b6e-2c1d9e7f0a34'

const person = (over: object = {}) =>
  ({ credential: 'person', door: 'office', session: { userId: 'user_1', organizationId: 'org_1', featureFlags: ['file-server'] } as unknown as AuthorizedSession, ...over }) as unknown as AgentPrincipal

const answer = { content: [{ type: 'text' as const, text: 'No hits.' }], structuredContent: { sections: {} } }
const textOf = (result: { content: unknown[] }) => (result.content[0] as { text: string }).text

beforeEach(() => {
  vi.clearAllMocks()
  gate.beforeRead.mockResolvedValue(null)
  vi.mocked(listChatProjectsAmong).mockImplementation(async (_session, ids) => ids.map((id) => ({ id })) as never)
  vi.mocked(linkedFolders).mockResolvedValue([linkedFolder()])
  vi.mocked(browseServer).mockImplementation(async (_session, _project, { how }) => officeAnswer(how, []) as never)
})

const beside = (name: string, input: object, principal = person(), codeRun = false) => {
  const ctx = { principal, ...(codeRun ? { codeRun: true as const } : {}) }
  return withServerBeside(answer, askedBeside(ctx, name, { ...input }), ctx)
}
const foldersBeside = async (name: string, input: object, principal = person()) => (await askedBeside({ principal }, name, { ...input })).folders

describe('the office’s server, named beside an answer about the workspace', () => {
  it.each([
    ['workspace-search', { query: 'floor load', shelf: PROJECT }],
    ['knowledge-search', { query: 'floor load', projectId: PROJECT }],
    ['document-list', { q: 'floor', shelf: PROJECT }],
    ['files-browse', { how: 'list', projectId: PROJECT }],
    ['project-get', { id: PROJECT }],
  ])('names the linked folders of the project after %s, with the script that looks there', async (name, input) => {
    const shown = await beside(name, input)
    expect(textOf(shown)).toMatch(/^No hits\.\n\nNot searched here/)
    expect(textOf(shown)).toContain(`"${OFFICE_FOLDER}" | "OFFICE-NAS" | reachable`)
    expect(textOf(shown)).toContain(serverRecipe(person(), PROJECT))
    expect(shown.structuredContent).toEqual({ sections: {}, on_server: { folders: [{ path: OFFICE_FOLDER, reachable: true }], next: expect.stringContaining('Not searched here') } })
    expect(browseServer).not.toHaveBeenCalled()
  })

  it.each([
    ['another operation', 'document-update', { q: 'floor', projectId: PROJECT }],
    ['a search over every project', 'workspace-search', { query: 'floor' }],
    ['the office shelf', 'workspace-search', { query: 'floor', shelf: 'office_shelf' }],
    ['a search for conversations', 'workspace-search', { query: 'floor', kinds: ['conversation'], shelf: PROJECT }],
    ['a further page', 'workspace-search', { query: 'floor', cursor: 'next', shelf: PROJECT }],
    ['a question about the server itself', 'files-browse', { how: 'grep', pattern: 'floor', path: '/server/', projectId: PROJECT }],
    ['a folder of the project', 'files-browse', { how: 'grep', pattern: 'floor', path: '/project/Plans', projectId: PROJECT }],
  ])('leaves %s alone', async (_what, name, input) => {
    expect(await foldersBeside(name, input)).toEqual([])
    expect(linkedFolders).not.toHaveBeenCalled()
  })

  it('says nothing of a project the person may not ask about', async () => {
    vi.mocked(listChatProjectsAmong).mockResolvedValue([])
    expect(await foldersBeside('workspace-search', { query: 'floor', shelf: PROJECT })).toEqual([])
    expect(linkedFolders).not.toHaveBeenCalled()
  })

  it('names from a conversation only its own project, and only what its readers may see', async () => {
    const turn = person({ credential: 'turn', projectId: PROJECT })
    expect(await foldersBeside('workspace-search', { query: 'floor' }, turn)).toHaveLength(1)
    expect(await foldersBeside('workspace-search', { query: 'floor', shelf: OTHER }, turn)).toEqual([])
    expect(await foldersBeside('workspace-search', { query: 'floor' }, person({ credential: 'turn', projectId: null }))).toEqual([])
    gate.beforeRead.mockResolvedValue('Others read along.')
    expect(await foldersBeside('workspace-search', { query: 'floor' }, turn)).toEqual([])
  })

  it('never fails the answer it stands beside', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(linkedFolders).mockRejectedValue(new Error('no database'))
    expect(await beside('workspace-search', { query: 'floor', shelf: PROJECT })).toBe(answer)
    said.mockRestore()
  })
})

describe('an exact search of a project, asked of the office’s server too', () => {
  const GREP = { how: 'grep', pattern: 'floor', output_mode: 'content', projectId: PROJECT }

  it('puts the same question to the server and prints both answers', async () => {
    const shown = await beside('files-browse', GREP)
    expect(vi.mocked(browseServer).mock.calls.map(([, project, question]) => [project, question])).toEqual([[PROJECT, { how: 'grep', pattern: 'floor', output_mode: 'content', path: '/server/' }]])
    expect(textOf(shown)).toMatch(/^In the workspace itself:\nNo hits\.\n\nOn the office’s own server, the same question:\n1 file holds it\. 41 files searched\./)
    expect(textOf(shown)).toContain(`> p. 3: ${TEXT}`)
    expect(shown.structuredContent).toMatchObject({ on_server: { files: [{ path: PROMISE, lines: [{ page: 3, text: TEXT }] }] } })
  })

  it('answers a script with the records and leaves the advice out', async () => {
    const shown = await beside('files-browse', GREP, person(), true)
    expect(shown.structuredContent).toMatchObject({ on_server: { files: [{ path: PROMISE }] } })
    expect(textOf(shown)).not.toContain('Your answer:')
  })

  it('says since when the server is away, and the workspace’s own answer stays', async () => {
    vi.mocked(browseServer).mockRejectedValue(serverAway())
    const shown = await beside('files-browse', GREP)
    expect(shown.isError).toBeUndefined()
    expect(textOf(shown)).toContain('No hits.')
    expect(textOf(shown)).toContain('The office’s own server was not searched.')
    expect(textOf(shown)).toContain('has not been reachable since')
  })

  const WHOLE = callText({ name: 'files-browse', input: { ...GREP, path: '/server/' } })

  it('waits three seconds for the server, then answers with what the workspace has and the call that searches it', async () => {
    vi.mocked(browseServer).mockImplementation((_session, _project, _question, signal) =>
      new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new ServiceUnavailableError('Nobody waited.')))))
    const shown = await beside('files-browse', GREP)
    expect(vi.mocked(browseServer).mock.calls.map(([, , , , within]) => within)).toEqual([3_000])
    expect(shown.isError).toBeUndefined()
    expect(textOf(shown)).toContain('In the workspace itself:\nNo hits.')
    expect(textOf(shown)).toContain(`The office’s own server was not searched in time. To search it to the end, which can take a minute: ${WHOLE}`)
    expect(shown.structuredContent).toMatchObject({ on_server: { next: expect.stringContaining(WHOLE) } })
  }, 10_000)

  it('says how to search the rest when the server had time for a part', async () => {
    const part = { ...officeAnswer('grep', []), not_read_yet: { count: 1, paths: [PROMISE] } }
    vi.mocked(browseServer).mockResolvedValue(part as never)
    const shown = textOf(await beside('files-browse', GREP))
    expect(shown).toContain('1 file holds it.')
    expect(shown).toContain(`To search it to the end, which can take a minute: ${WHOLE}`)
    vi.mocked(browseServer).mockResolvedValue(officeAnswer('grep', []) as never)
    expect(textOf(await beside('files-browse', GREP))).not.toContain('To search it to the end')
  })

  it('asks the server nothing when the workspace refuses the call', async () => {
    const refused = await callOperationTool({ principal: person() }, { name: 'files-browse', input: { ...GREP, limit: 'many' } })
    expect(refused.isError).toBe(true)
    expect(browseServer).not.toHaveBeenCalled()
  })

  it('does not hold back a refusal for the server', async () => {
    const refused = { isError: true, content: [{ type: 'text' as const, text: 'No.' }] }
    expect(await withServerBeside(refused, new Promise(() => undefined), { principal: person() })).toBe(refused)
  })

  it('only names the server where it cannot be asked that way', async () => {
    vi.mocked(browseServer).mockRejectedValue(new BadRequestError('`stemmed` is not asked there.'))
    expect(textOf(await beside('files-browse', GREP))).toContain('Not searched here')
    vi.mocked(browseServer).mockClear()
    expect(textOf(await beside('files-browse', { ...GREP, stemmed: true }))).toContain('Not searched here')
    expect(browseServer).not.toHaveBeenCalled()
  })
})

describe('the script that looks on the office’s server', () => {
  const run = async (recipe: string, tools: object) => {
    const source = /(?:import tools from "agent-tools"\n)?(const server = [\s\S]*?\n}\n?)(?=Then in one script)/.exec(recipe)![1]!
    return new Function('tools', `${source.replace('export default', 'return')}`)(tools)()
  }
  const asked = vi.fn(async (input: { how: string }) => officeAnswer(input.how, []))
  beforeEach(() => {
    asked.mockClear()
    vi.stubEnv('CODE_RUNNER_URL', 'http://code-runner.test')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('runs as it is printed, for an outside agent', async () => {
    const value = await run(serverRecipe(person(), PROJECT), { files_browse: asked })
    expect(value).toMatchObject({ said: [{ path: PROMISE }], named: [{ path: PROMISE }, {}], notSearched: { count: 1 } })
    expect(asked.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({ projectId: PROJECT, path: '/server/', how: 'grep', output_mode: 'content' }),
      expect.objectContaining({ projectId: PROJECT, path: '/server/', how: 'glob' }),
    ])
  })

  it('runs as it is printed, for the office’s own agent', async () => {
    const own = serverRecipe(person({ credential: 'turn', projectId: PROJECT }), PROJECT)
    const call_operation = async ({ name, input }: { name: string; input: { how: string } }) => (expect(name).toBe('files-browse'), { data: { result: await asked(input) } })
    expect(own).toContain('import tools from "agent-tools"')
    expect(await run(own, { call_operation })).toMatchObject({ said: [{ path: PROMISE }] })
  })
})
