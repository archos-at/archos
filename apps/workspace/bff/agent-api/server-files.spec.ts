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
  manyInOneGo: vi.fn(async () => null),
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
import { browseServer, linkedFolders, manyInOneGo, stageServerFile } from '@/lib/file-server/service'
import { BACKEND_OPERATIONS, type BackendOperation, callBackendOperation } from './backend-operations'
import { type ConversationAudience, READ_REFUSALS, conversationAudienceOf } from './conversation-audience'
import { runBackendOperation, runOperation } from './discovery'
import { callOperation } from './dispatch'
import { NOT_ALLOWED } from './first-words'
import { proposeOperation } from './operation-proposals'
import type { AgentPrincipal } from './principal'
import { sharedConversationReadRefusal } from './read-gate'
import { HOW_TO_ANSWER } from './print'
import { recordOperationCalled } from './telemetry'
import { doorCall } from './testing/door-call'
import { OFFICE_FOLDER, PROMISE, SCAN, TEXT, linkedFolder, nothingLinked, officeAnswer, serverAway } from './testing/office-server'

const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const OTHER_PROJECT = '3f2b8c1e-5d47-4a90-8b6e-2c1d9e7f0a34'
const KEPT = '8a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c'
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
    expect(shown).toContain(`Not searched, 1 file gives no text: scans and drawings, which only document-look can tell, and damaged or locked files, which \`how: read\` names: "${SCAN}".`)
  })

  it('searches a pattern that stands nowhere as wording as the pattern it is, and says so', async () => {
    const none = { files: [], total: 0, complete: true }
    const answers = (question: { mode?: unknown; how: string }) => (question.mode === 'regex' ? officeAnswer('grep', []) : none) as never
    vi.mocked(browseServer).mockImplementation(async (_session, _project, question) => answers(question))
    const ask = (over: object) => browse(outside(), { projectId: PROJECT, how: 'grep', path: '/server/', pattern: 'floor|slab', ...over })

    expect(text(await ask({}))).toContain('so it was searched as a pattern. 1 file holds it.')
    expect(askedOf().map(({ question }) => question.mode)).toEqual([undefined, 'regex'])
    expect(text(await ask({ mode: 'exact' }))).toContain('No file holds it.')
    expect(text(await ask({ pattern: 'floor' }))).toContain('No file holds it.')
    expect(browseServer).toHaveBeenCalledTimes(4)
  })

  it('does not search a second time after a long search, and says how the wording was read', async () => {
    const now = vi.spyOn(Date, 'now')
    vi.mocked(browseServer).mockImplementation(async () => {
      now.mockReturnValue(Date.now() + 20_000)
      return { files: [], total: 0, complete: true }
    })
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'grep', path: '/server/', pattern: 'floor|slab' }))
    now.mockRestore()
    expect(browseServer).toHaveBeenCalledTimes(1)
    expect(shown).toContain('No file holds it.')
    expect(shown).toContain('its folder on the server is not linked here')
    expect(shown).toContain('the same call with `mode: "regex"`')
  })

  it('reads several files at once and says what to do with one that holds no text', async () => {
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'read', paths: [PROMISE, SCAN] }))

    expect(askedOf()[0].question).toEqual({ how: 'read', paths: [PROMISE, SCAN] })
    expect(shown).toContain('2 files.')
    expect(shown).toContain('look at it with document-look')
    expect(shown).toContain(HOW_TO_ANSWER)
    expect(HOW_TO_ANSWER).toContain('copies nothing into the project')
  })

  it('gives every file it read the address that opens it: the one kept in the project, or the server’s own', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://office.example.test')
    const newer = `${OFFICE_FOLDER}/Plans/S-101 é.pdf`
    vi.mocked(browseServer).mockResolvedValue({
      files: [
        { path: PROMISE, text: [{ page: 3, text: TEXT }], in_project: { document_id: KEPT, newer: false } },
        { path: newer, text: [{ page: 1, text: 'Index D' }], in_project: { document_id: KEPT, newer: true } },
        { path: SCAN, problem: 'no_text', in_project: { document_id: KEPT, newer: false, differs: true } },
        { path: `${OFFICE_FOLDER}/gone.pdf`, problem: 'not_found' },
      ],
    } as never)

    const { structuredContent, content } = await browse(outside(), { projectId: PROJECT, how: 'read', paths: [PROMISE, newer, SCAN] })

    const { files } = structuredContent as { files: { url?: string; text: unknown[] }[] }
    expect(files.map(({ url }) => url?.replace(/^https?:\/\/[^/]+/, ''))).toEqual([
      `/app/projects/${PROJECT}/files?doc=${KEPT}&page=3`,
      `/app/projects/${PROJECT}/files/server/2019%20School/Plans/S-101%20%C3%A9.pdf?page=1`,
      `/app/projects/${PROJECT}/files/server/2019%20School/Permits/Permit.pdf?page=1`,
      undefined,
    ])
    expect(files.map(({ text }) => text.length)).toEqual([1, 1, 0, 0])
    const shown = text({ content })
    expect(shown).toContain(' | in the project | ')
    expect(shown).toContain(' | in the project, this one is newer | ')
    expect(shown).toContain(' | in the project, this one may be another state | ')
  })

  it('says which pages of a file it read are scans', async () => {
    vi.mocked(browseServer).mockResolvedValue({ files: [{ path: PROMISE, pages: 4, text: [{ page: 3, text: TEXT }], without_text: [1, 2] }] } as never)
    expect(text(await browse(outside(), { projectId: PROJECT, how: 'read', path: PROMISE }))).toContain('Pages 1, 2 hold no text here (scan or drawing): document-look shows them.')
  })

  it('takes a path without `how`: a file is read, a folder listed', async () => {
    for (const input of [{ path: PROMISE }, { path: OFFICE_FOLDER }, { path: '/server/', paths: [PROMISE] }]) {
      await runOperation({ principal: outside() }, 'files-browse', Object.assign({ projectId: PROJECT }, input) as object)
    }
    expect(askedOf().map(({ question }) => question)).toEqual([
      { how: 'read', path: PROMISE },
      { how: 'list', path: OFFICE_FOLDER, limit: 1000 },
      { how: 'read', paths: [PROMISE] },
    ])
  })

  it('asks the server what changed since a day', async () => {
    await browse(outside(), { projectId: PROJECT, how: 'list', path: '/server/', changed_since: '2026-12-01' })
    expect(askedOf()[0].question).toEqual({ how: 'list', path: '/server/', changed_since: '2026-12-01', limit: 1000 })
  })

  it('says a folder once above its files where that is shorter', async () => {
    const files = ['S-101_C.pdf', 'S-101_D.pdf', 'S-102_A.pdf'].map((name) => ({ path: `${OFFICE_FOLDER}/Plans/${name}`, size: 1024, modified: '2024-03-12T08:00:00Z' }))
    vi.mocked(browseServer).mockResolvedValue({ files, total: 3, complete: true } as never)
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'glob', path: '/server/', pattern: '*.pdf' }))
    expect(shown.split(`${OFFICE_FOLDER}/Plans/`)).toHaveLength(2)
    expect(shown).toContain(`"${OFFICE_FOLDER}/Plans/"\n"S-101_C.pdf" | 1.0 KiB | 2024-03-12\n"S-101_D.pdf"`)
  })

  it('says which folder to ask alone, and which files were searched only in part', async () => {
    vi.mocked(browseServer).mockResolvedValue({ files: [], total: 40, complete: false, cut_short: ['/server/Archive'], partly_read: { count: 1, paths: ['/server/Plans/log.txt'] } })

    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'grep', path: '/server/', pattern: 'door' }))

    expect(shown).toContain('"/server/Archive" has more than fits here')
    expect(shown).toContain('Searched only in part, 1 file has pages that are scans or could not be read; read it to see which: "/server/Plans/log.txt".')
  })

  it('names what holds no text by folder, so that a long list stays short', async () => {
    const scans = [1, 2, 3].map((number) => `${OFFICE_FOLDER}/Site/Report ${number}.pdf`)
    vi.mocked(browseServer).mockResolvedValue({ files: [], total: 0, complete: true, without_text: { count: 4, paths: [...scans, SCAN] } } as never)
    const shown = text(await browse(outside(), { projectId: PROJECT, how: 'grep', path: '/server/', pattern: 'floor' }))
    expect(shown).toContain(`"${OFFICE_FOLDER}/Site/": "Report 1.pdf", "Report 2.pdf", "Report 3.pdf"; "${SCAN}".`)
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

    expect(result.structuredContent).toEqual({ ...officeAnswer('grep', []), result: text(result) })
    expect(text(result)).not.toContain(HOW_TO_ANSWER)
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
    expect(text(mixed)).toContain('each path under /server/')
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

  it('asks for the person’s yes before it fills a project, and runs with it', async () => {
    vi.mocked(manyInOneGo).mockResolvedValue(14)
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { files: [] } })

    const asked = await runOperation({ principal: outside() }, ...keep)
    expect(asked.isError).toBe(true)
    expect(text(asked)).toContain('that would be 14 files at once')
    expect(text(asked)).toContain('"confirmed": true')
    expect(callOperation).not.toHaveBeenCalled()

    const confirmed = await runOperation({ principal: outside() }, ...doorCall('server-files-keep', { params: { id: PROJECT }, body: { paths: [PROMISE], confirmed: true } }))
    expect(confirmed.isError).toBeFalsy()
    expect(callOperation).toHaveBeenCalledTimes(1)
  })
})
