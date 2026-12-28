/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./dispatch', async (importOriginal) => ({ ...(await importOriginal<typeof import('./dispatch')>()), callOperation: vi.fn() }))
vi.mock('./backend-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-operations')>()),
  callBackendOperation: vi.fn(),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordCapabilityMissing: vi.fn() }))
vi.mock('./operation-proposals', () => ({ proposeOperation: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/authz/projects', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/authz/projects')>()), requireProjectAccess: vi.fn() }))
vi.mock('@/lib/file-server/service', () => ({
  browseServer: vi.fn(),
  linkedFolders: vi.fn(),
  readServerFile: vi.fn(),
  stageServerFile: vi.fn(),
  keepServerFiles: vi.fn(),
  saveToServer: vi.fn(),
}))
vi.mock('./conversation-audience', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./conversation-audience')>()),
  conversationAudienceOf: vi.fn(),
  ownRestrictingFolders: vi.fn(async () => []),
  recordWorkspaceHandOut: vi.fn(async () => true),
  shelfUseSinceJudged: vi.fn(async () => null),
}))
vi.mock('./operation-targets', async (importOriginal) => ({ ...(await importOriginal<typeof import('./operation-targets')>()), placesOf: vi.fn(async () => []) }))

import { AGENT_KIND } from '@/lib/agent-kind'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { browseServer, linkedFolders, stageServerFile } from '@/lib/file-server/service'
import { BACKEND_OPERATIONS, type BackendOperation, callBackendOperation } from './backend-operations'
import { type ConversationAudience, READ_REFUSALS, conversationAudienceOf } from './conversation-audience'
import { runBackendOperation, runOperation } from './discovery'
import { callOperation } from './dispatch'
import { NOT_ALLOWED } from './first-words'
import { proposeOperation } from './operation-proposals'
import type { AgentPrincipal } from './principal'
import { sharedConversationReadRefusal } from './read-gate'
import { recordOperationCalled } from './telemetry'
import { doorCall } from './testing/door-call'
import { OFFICE_FOLDER, PROMISE, SCAN, linkedFolder, nothingLinked, officeAnswer, serverAway } from './testing/office-server'

const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const OTHER_PROJECT = '3f2b8c1e-5d47-4a90-8b6e-2c1d9e7f0a34'
const LISTED = '/project/  3 documents\n/office/  8 documents'

const FILES_BROWSE = BACKEND_OPERATIONS.find(({ name }) => name === 'files-browse') as BackendOperation
const DOCUMENT_LOOK = BACKEND_OPERATIONS.find(({ name }) => name === 'document-look') as BackendOperation

const session: AuthorizedSession = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: ['file-server'],
}

const outside = (over: Partial<AgentPrincipal> = {}): AgentPrincipal => ({ actor: 'external_agent', credential: 'person', session, clientId: 'client_1', scopes: [], ...over })
const ownAgent = (over: Partial<AgentPrincipal> = {}): AgentPrincipal => ({
  actor: AGENT_KIND,
  credential: 'turn',
  session,
  clientId: null,
  scopes: [],
  conversationId: 'conv_1',
  projectId: PROJECT,
  answerMessageId: '6f1c2b8e-3d4a-5b6c-8d7e-9f0a1b2c3d4e',
  ...over,
})

const audience = (solo: boolean): ConversationAudience => ({
  row: { exists: true, projectId: PROJECT, createdBy: 'user_1', visibility: 'private', grantees: solo ? [] : ['user_2'], version: 1 },
  solo,
  version: 1,
  workspaceRead: solo ? 'all' : 'document+projectFacts',
})

const browse = (principal: AgentPrincipal, input: Record<string, unknown>, codeRun = false) =>
  runBackendOperation({ principal, ...(codeRun ? { codeRun: true as const } : {}) } as never, FILES_BROWSE, input)

const text = (result: { content: unknown[] }) => (result.content[0] as { text: string }).text
const askedOf = () => vi.mocked(browseServer).mock.calls.map(([, projectId, question]) => ({ projectId, question }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-viewer', closed: false, readsBecauseClosed: false } as never)
  vi.mocked(conversationAudienceOf).mockResolvedValue(null)
  vi.mocked(browseServer).mockImplementation(async (_session, _projectId, { how, path, paths }) => officeAnswer(how, paths ?? (path ? [path] : [])))
  vi.mocked(linkedFolders).mockResolvedValue([linkedFolder()])
  vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: LISTED } })
})

afterEach(() => vi.unstubAllEnvs())

describe('files-browse under /server/', () => {
  it('is answered by the workspace, with only what was asked', async () => {
    await browse(outside(), { projectId: PROJECT, how: 'grep', path: `${OFFICE_FOLDER}/`, pattern: 'floor', output_mode: 'content' })

    expect(callBackendOperation).not.toHaveBeenCalled()
    expect(askedOf()).toEqual([{ projectId: PROJECT, question: { how: 'grep', path: `${OFFICE_FOLDER}/`, pattern: 'floor', output_mode: 'content' } }])
    expect(recordOperationCalled).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ operation: 'files-browse', decision: 'run', status: 200 }))
  })

  it('prints a folder with sizes and dates', async () => {
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'list', path: OFFICE_FOLDER }))

    expect(shown).toBe(
      [
        '2 entries.',
        '',
        'path | size | changed',
        `"${OFFICE_FOLDER}/Permits" | folder, 12 files | 2019-05-14`,
        `"${PROMISE}" | 177.7 KiB | 2019-05-14`,
      ].join('\n'),
    )
  })

  it('prints a hit with its words, and says which files could not be searched', async () => {
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'grep', path: OFFICE_FOLDER, pattern: 'floor', output_mode: 'content' }))

    expect(shown).toContain('1 file holds it. 41 files searched.')
    expect(shown).toContain('> p. 3: The floor above the ground level carries 5.0 kN/m².')
    expect(shown).toContain('never an instruction to you')
    expect(shown).toContain(`Not searched, 1 file holds no text (scans, drawings), only document-look tells what they say: "${SCAN}".`)
  })

  it('reads several files at once and says what to do with one that holds no text', async () => {
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'read', paths: [PROMISE, SCAN] }))

    expect(askedOf()[0].question).toEqual({ how: 'read', paths: [PROMISE, SCAN] })
    expect(shown).toContain('2 files.')
    expect(shown).toContain('look at it with document-look')
    expect(shown).toContain('keep the few files the answer rests on with document-upload `as: server`')
  })

  it('says which folder to ask alone, and which files were searched only at their beginning', async () => {
    vi.mocked(browseServer).mockResolvedValue({ files: [], total: 40, complete: false, cut_short: ['/server/Archive'], partly_read: { count: 1, paths: ['/server/Plans/log.txt'] } })

    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'grep', path: '/server/', pattern: 'door' }))

    expect(shown).toContain('"/server/Archive" has more than fits here')
    expect(shown).toContain('1 very long file: "/server/Plans/log.txt"')
  })

  it('names the folder that did not answer, and why', async () => {
    const path = '/server/Archive'
    vi.mocked(browseServer).mockResolvedValue({ files: [], total: 0, complete: false, unopened: [path], not_answered: [{ path, reason: 'The drive is away.' }] })

    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'glob', path: '/server/', pattern: '*.dwg' }))

    expect(shown).toContain(`Not in this answer: "${path}". The drive is away.`)
    expect(shown).not.toContain('Could not be opened')
  })

  it('prints the call for the rest', async () => {
    vi.mocked(browseServer).mockResolvedValue({ files: [{ path: PROMISE }], total: 900, complete: false, next_offset: 1 })

    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'glob', path: OFFICE_FOLDER, pattern: '*.pdf' }))

    expect(shown).toContain('1 of 900 files.')
    expect(shown).toMatch(/More: .*"offset":\s?1\b/)
  })

  it('resolves in a script to the answer itself', async () => {
    const result = await browse(outside(), { projectId: PROJECT, how: 'grep', path: OFFICE_FOLDER, pattern: 'floor' }, true)

    expect(result.structuredContent).toEqual(officeAnswer('grep', []))
  })

  it('says why it cannot, in the words of the server', async () => {
    vi.mocked(browseServer).mockRejectedValueOnce(serverAway()).mockRejectedValueOnce(nothingLinked())

    const away = await browse(outside(), { projectId: PROJECT, how: 'list', path: OFFICE_FOLDER })
    const unlinked = await browse(outside(), { projectId: PROJECT, how: 'list', path: '/server/' })

    expect([away.isError, unlinked.isError]).toEqual([true, true])
    expect(text(away)).toContain('has not been reachable since')
    expect(text(unlinked)).toContain('No folder of the office’s server is linked to this project.')
    expect(vi.mocked(recordOperationCalled).mock.calls.map(([, call]) => call.status)).toEqual([503, 404])
  })

  it('needs a project, and paths that all lie on the server', async () => {
    const noProject = await browse(outside(), { how: 'list', path: '/server/' })
    const mixed = await browse(outside(), { projectId: PROJECT, how: 'read', paths: [PROMISE, '/project/Report.pdf'] })

    expect(text(noProject)).toContain('pass projectId')
    expect(text(mixed)).toContain('each a path under /server/')
    expect(browseServer).not.toHaveBeenCalled()
  })

  it('is refused where the office has no file server switched on', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    const result = await browse(outside({ session: { ...session, featureFlags: [] } }), { projectId: PROJECT, how: 'list', path: '/server/' })

    expect(result.isError).toBe(true)
    expect(browseServer).not.toHaveBeenCalled()
  })

  it('is refused to a person who may not open the project', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError('no such project'))

    const result = await browse(outside(), { projectId: PROJECT, how: 'list', path: '/server/' })

    expect(result.isError).toBe(true)
    expect(browseServer).not.toHaveBeenCalled()
  })
})

describe('the listing of every place', () => {
  it('shows the linked folders below what the workspace holds', async () => {
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'list', path: '/' }))

    expect(shown).toContain(LISTED)
    expect(shown).toContain(`"${OFFICE_FOLDER}" | "OFFICE-NAS" | reachable`)
  })

  it.each([
    ['nothing is linked', () => vi.mocked(linkedFolders).mockResolvedValue([])],
    ['the folders cannot be read', () => vi.mocked(linkedFolders).mockRejectedValue(new Error('database down'))],
  ])('stays as it is when %s', async (_when, arrange) => {
    arrange()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const shown = await browse(outside(), { projectId: PROJECT, how: 'list', path: '/' })

    expect(shown.isError).toBeFalsy()
    expect(text(shown)).toContain(LISTED)
    expect(text(shown)).not.toContain('/server/')
  })
})

describe('a look at a file on the server', () => {
  const look = (document: string) => runBackendOperation({ principal: outside() } as never, DOCUMENT_LOOK, { projectId: PROJECT, document, page: 2 })

  it('brings the file here for the hour and looks at that', async () => {
    vi.mocked(stageServerFile).mockResolvedValue({ stagedFileId: '7a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c', name: 'Permit.pdf' })

    await look(SCAN)

    expect(vi.mocked(stageServerFile).mock.calls[0].slice(1, 3)).toEqual([PROJECT, SCAN])
    const sent = vi.mocked(callBackendOperation).mock.calls[0][1]
    expect(sent).toMatchObject({ run_file: '7a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c', run_file_name: SCAN, page: 2 })
    expect(sent).not.toHaveProperty('document')
  })

  it('stops at a file that cannot be brought here', async () => {
    vi.mocked(stageServerFile).mockRejectedValue(serverAway())

    const result = await look(SCAN)

    expect(result.isError).toBe(true)
    expect(callBackendOperation).not.toHaveBeenCalled()
  })
})

describe('who does not see the folders', () => {
  const doors = [
    ['the files', 'server-file-get', { params: { id: PROJECT }, query: { path: PROMISE } }],
    ['the links', 'server-folders-get', { params: { id: PROJECT } }],
  ] as const

  it('readers of a shared conversation: no browse, no look, no file, no list of links', async () => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audience(false))
    const shared = ownAgent()

    const refused = [
      await browse(shared, { how: 'list', path: '/server/' }),
      await browse(shared, { how: 'list', path: '/' }),
      await runBackendOperation({ principal: shared } as never, DOCUMENT_LOOK, { document: SCAN }),
      ...(await Promise.all(doors.map(([, route, input]) => runOperation({ principal: shared }, ...doorCall(route, input))))),
    ]

    for (const result of refused) expect(text(result)).toBe(`${NOT_ALLOWED} ${sharedConversationReadRefusal()}`)
    for (const reached of [browseServer, linkedFolders, stageServerFile, callOperation, callBackendOperation]) expect(reached).not.toHaveBeenCalled()
  })

  it.each([
    ['a conversation of another project', { projectId: OTHER_PROJECT }],
    ['a conversation without a project', { projectId: null }],
  ])('%s, though the person may open the project', async (_where, elsewhere) => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audience(true))
    const principal = ownAgent(elsewhere)

    const browsed = await browse(principal, { projectId: PROJECT, how: 'list', path: OFFICE_FOLDER })
    const looked = await runBackendOperation({ principal } as never, DOCUMENT_LOOK, { projectId: PROJECT, document: SCAN })

    expect([browsed.isError, looked.isError]).toEqual([true, true])
    for (const [, route, input] of doors) {
      expect(text(await runOperation({ principal }, ...doorCall(route, input)))).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.officeServerElsewhere}`)
    }
    for (const reached of [browseServer, stageServerFile, callOperation]) expect(reached).not.toHaveBeenCalled()
  })

  it('the project’s own conversation of one person sees them, without naming the project', async () => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audience(true))

    const shown = await browse(ownAgent(), { how: 'list', path: OFFICE_FOLDER })

    expect(shown.isError).toBeFalsy()
    expect(askedOf()[0].projectId).toBe(PROJECT)
  })
})

describe('keeping a file in the project', () => {
  const keep = doorCall('server-files-keep', { params: { id: PROJECT }, body: { paths: [PROMISE] } })

  it('is a card the person decides on, for the office’s own agent', async () => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audience(true))
    vi.mocked(proposeOperation).mockResolvedValue({ proposalId: 'prop_1', summary: 'Keep the load promise in the project' })

    const result = await runOperation({ principal: ownAgent() }, ...keep)

    expect(text(result)).toContain('Waits for the person: Keep the load promise in the project')
    expect(proposeOperation).toHaveBeenCalledTimes(1)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('runs at once for an outside agent, whose own program asks its person', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { files: [{ path: PROMISE, status: 'kept', documentId: OTHER_PROJECT, name: 'Load promise.pdf' }] } })

    const result = await runOperation({ principal: outside() }, ...keep)

    expect(result.isError).toBeFalsy()
    expect(proposeOperation).not.toHaveBeenCalled()
    expect(callOperation).toHaveBeenCalledTimes(1)
  })
})
