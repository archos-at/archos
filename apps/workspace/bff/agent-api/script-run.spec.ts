/**
 * @vitest-environment node
 */

import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type WebSocket, WebSocketServer } from 'ws'
import { AGENT_KIND } from '@/lib/agent-kind'
import { MAX_INLINE_FILE_BYTES } from './script-run-files'
import { RUN_PROPOSAL_CAP } from '@/lib/agent-host-contract.generated'


const visible = new Set(['project-list', 'document-delete', 'knowledge-search', 'files-browse', 'document-upload'])
const destructive = new Set(['document-delete'])

vi.mock('./policy', async (original) => ({
  ...(await original<typeof import('./policy')>()),
  doorOfPrincipal: (principal: { door?: string }) => principal.door ?? 'office',
  retiredNameRefusal: () => undefined,
  findCallableOperation: (_principal: unknown, name: string) => (visible.has(name) && name !== 'knowledge-search' ? { name } : undefined),
  findVisibleBackendOperation: (_principal: unknown, name: string) => (name === 'knowledge-search' ? { name } : undefined),
}))
vi.mock('./confirmation', () => ({
  needsThePerson: (_principal: unknown, call: { operation: string; input: object }) => destructive.has(call.operation) && !('answerPage' in call.input),
}))
const callOperationTool = vi.fn()
vi.mock('./discovery-call', async (original) => ({
  ...(await original<typeof import('./discovery-call')>()),
  callOperationTool: (...args: unknown[]) => callOperationTool(...args),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: () => undefined, recordOperationMissing: () => undefined }))
const linkRunFile = vi.fn()
vi.mock('./script-run-link', () => ({ RUN_FILE_LINK_SECONDS: 3600, linkRunFile: (...args: unknown[]) => linkRunFile(...args) }))
const skillsForRun = vi.fn()
vi.mock('./script-run-skills', () => ({ RUN_SKILLS_ROOT: '/workspace/skills/', skillsForRun: (...args: unknown[]) => skillsForRun(...args) }))

const designForRun = vi.fn()
vi.mock('./script-run-design', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./script-run-design')>()),
  designForRun: (...args: unknown[]) => designForRun(...args),
}))

const { SCRIPT_RUN_TOOL, offersScriptRun, runScript } = await import('./script-run')
const { RUN_PROPOSALS_SPENT } = await import('./proposal-budget')
const { runFile, withRunFiles } = await import('./run-files')

type Received = { type: string; tools?: string[]; input?: unknown; timeoutMs?: number }

let server: WebSocketServer
let script: (socket: WebSocket, run: Received) => void
let runnerUrl = ""
const received: Received[] = []

beforeAll(async () => {
  server = new WebSocketServer({ port: 0, path: '/run' })
  server.on('connection', (socket) => {
    socket.once('message', (raw) => {
      const run = JSON.parse(String(raw)) as Received
      received.push(run)
      script(socket, run)
    })
  })
  await new Promise((done) => server.once('listening', done))
  runnerUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
  server.close()
})

beforeEach(() => {
  vi.stubEnv('CODE_RUNNER_URL', runnerUrl)
  received.length = 0
  callOperationTool.mockReset()
  linkRunFile.mockReset()
  linkRunFile.mockResolvedValue({ refused: 'no file store in this spec' })
  skillsForRun.mockReset()
  skillsForRun.mockResolvedValue({ files: [], skills: [], leftOut: {} })
  designForRun.mockReset()
  designForRun.mockResolvedValue({ files: [], name: null, revision: null, leftOut: null })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const outside = {
  principal: { actor: 'external_agent', credential: 'person', door: 'office', session: { organizationId: 'o1', userId: 'u1' } },
  mode: 'discovery',
} as never
const bytes64 = (...parts: Array<string | number[]>) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part)))).toString('base64')
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PNG_END = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]
const PNG = bytes64(PNG_HEAD, PNG_END)
const JPEG_UP_TO_SCAN = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, 0xff, 0xda, 0x00, 0x02]
const budgeted = { ...(outside as object), proposals: { left: RUN_PROPOSAL_CAP } }

function callsThen(calls: Array<{ name: string; args: unknown }>, finish: (replies: unknown[]) => unknown) {
  return (socket: WebSocket) => {
    const replies: unknown[] = []
    socket.on('message', (raw) => {
      replies.push(JSON.parse(String(raw)))
      if (replies.length === calls.length) {
        socket.send(JSON.stringify({ type: 'result', status: 200, body: finish(replies) }))
      }
    })
    calls.forEach((call, id) => socket.send(JSON.stringify({ type: 'tool_call', id, ...call })))
    if (calls.length === 0) socket.send(JSON.stringify({ type: 'result', status: 200, body: finish([]) }))
  }
}

describe('script-run, code mode for an outside agent', () => {
  it('is offered to an outside agent on the office door, never to the in-product agent or the platform door', () => {
    expect(offersScriptRun({ actor: 'external_agent', credential: 'person', door: 'office' } as never)).toBe(true)
    expect(offersScriptRun({ actor: AGENT_KIND, credential: 'turn', door: 'office' } as never)).toBe(false)
    expect(offersScriptRun({ actor: 'external_agent', credential: 'person', door: 'platform' } as never)).toBe(false)
  })

  it('states the proposals one run files where the run is described and where one more is refused', () => {
    expect(SCRIPT_RUN_TOOL.description).toContain(`At most 50 calls, ${RUN_PROPOSAL_CAP} proposals and 180 s per run`)
    expect(RUN_PROPOSALS_SPENT).toMatch(new RegExp(`^This run has filed ${RUN_PROPOSAL_CAP} proposals, the most one run files`))
  })

  it('hands the runner the declared names and answers a call with the operation run as the person', async () => {
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: '{}' }], structuredContent: { projects: [{ id: 'p1' }] } })
    script = callsThen([{ name: 'project_list', args: { query: { nameContains: 'Holz' } } }], (replies) => ({
      status: 'ok',
      value: (replies[0] as { value: unknown }).value,
      stdout: '',
      stderr: '',
      files: [],
      durationMs: 12,
    }))
    const result = await runScript(outside, { source: 'export default async () => 1', operations: ['project-list'], input: { a: 1 } })

    expect(received[0]).toMatchObject({ type: 'run', tools: ['project_list'], input: { a: 1 }, timeoutMs: 60_000 })
    expect(callOperationTool).toHaveBeenCalledWith({ ...budgeted, codeRun: true, takesFiles: expect.anything() }, { name: 'project-list', input: { query: { nameContains: 'Holz' } } })
    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({ status: 'ok', value: { projects: [{ id: 'p1' }] }, calls: [{ operation: 'project-list', ok: true }] })
  })

  it('says how to answer after reading on the office’s server, and not after a copy alone', async () => {
    const read = { name: 'files_browse', args: { how: 'read', projectId: 'p1', path: '/server/School/Letter.pdf' } }
    const keep = { name: 'document_upload', args: { as: 'server', projectId: 'p1', paths: ['/server/School/Letter.pdf'] } }
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: '{}' }], structuredContent: {} })
    const saidAfter = async (made: (typeof read | typeof keep)[]) => {
      script = callsThen(made, () => ({ status: 'ok', value: null, files: [] }))
      const result = await runScript(outside, { source: 'x', operations: ['files-browse', 'document-upload'] })
      return (result.content[0] as { text: string }).text
    }
    expect(await saidAfter([read])).toContain('An answer copies nothing into the project')
    expect(await saidAfter([keep])).not.toContain('An answer copies nothing into the project')
  })

  it('runs an agent read tool with its own arguments', async () => {
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: 'passages' }] })
    script = callsThen([{ name: 'knowledge_search', args: { query: 'Brandabschottung' } }], (replies) => ({ status: 'ok', value: replies, files: [] }))
    await runScript(outside, { source: 'x', operations: ['knowledge-search'] })
    expect(callOperationTool).toHaveBeenCalledWith({ ...budgeted, codeRun: true, takesFiles: expect.anything() }, { name: 'knowledge-search', input: { query: 'Brandabschottung' } })
  })

  it('refuses inside a script what needs the person, and an operation it did not declare, without running either', async () => {
    script = callsThen(
      [
        { name: 'document_delete', args: { params: { id: 'd1' } } },
        { name: 'project_list', args: {} },
        { name: 'document_delete', args: { params: { id: 'd1' }, answerPage: 1 } },
      ],
      (replies) => ({ status: 'ok', value: replies, files: [] }),
    )
    const result = await runScript(outside, { source: 'x', operations: ['document-delete'] })
    const replies = (result.structuredContent as { value: Array<{ ok: boolean; error: string }> }).value

    expect(callOperationTool).not.toHaveBeenCalled()
    expect(replies[0]).toMatchObject({ ok: false, error: expect.stringContaining('delete-operation') })
    expect(replies[2]).toMatchObject({ ok: false, error: expect.stringContaining('delete-operation') })
    expect(replies[1]).toMatchObject({ ok: false, error: 'project_list is called under a name built at run time: name it in operations.' })
  })

  it('hands over a tool the script picks by a quoted name, and nothing else it quotes', async () => {
    script = callsThen([], () => ({ status: 'ok', value: null, files: [] }))
    const picks = 'export default async () => { const t = (n, i) => tools[n](i); return [await t("project_list", {}), await t("wien", {})] }'
    await runScript(outside, { source: picks })
    expect(received[0]).toMatchObject({ tools: ['project_list'] })

    await runScript(outside, { source: 'export default async () => "project_list"' })
    expect(received[1]).toMatchObject({ tools: [] })
  })

  it('says how to hand over a tool whose name the script builds', async () => {
    const lost = ['ReferenceError: tools is not defined', 'Error: This run cannot call "project_get". It can call: project_list.']
    for (const value of lost) {
      script = callsThen([], () => ({ status: 'ok', value, files: [] }))
      const result = await runScript(outside, { source: 'export default async () => tools["project" + "_get"]({})' })
      expect((result.content[0] as { text: string }).text).toContain('list its operation in `operations`')
    }
    script = callsThen([], () => ({ status: 'ok', value: 'done', files: [] }))
    const fine = await runScript(outside, { source: 'export default async () => "done"' })
    expect((fine.content[0] as { text: string }).text).not.toContain('`operations`')
  })

  it('finds the operations a script calls in its source', async () => {
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: '{}' }], structuredContent: {} })
    script = callsThen([{ name: 'project_list', args: {} }], () => ({ status: 'ok', value: null, files: [] }))
    const source = 'export default async () => { await tools.project_list({}); await tools.project_list({}); await tools.document_get({}) }'
    await runScript(outside, { source })

    expect(received[0]).toMatchObject({ tools: ['project_list', 'document_get'] })
    expect(callOperationTool).toHaveBeenCalledWith({ ...budgeted, codeRun: true, takesFiles: expect.anything() }, { name: 'project-list', input: {} })
  })

  const answersAFile = (cancel: () => void) =>
    withRunFiles({ content: [] }, [runFile('plan', 'plan.pdf', 'application/pdf', 3, new ReadableStream({ cancel }))])

  it('says so where the runner cannot take a file, as one still to be updated', async () => {
    const cancel = vi.fn()
    callOperationTool.mockResolvedValue(answersAFile(cancel))
    script = callsThen([{ name: 'project_list', args: {} }], (replies) => ({ status: 'ok', value: replies, files: [] }))

    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })

    expect((result.structuredContent as { value: unknown[] }).value[0]).toMatchObject({ ok: false, error: expect.stringContaining('could not be handed to the script') })
    expect(cancel).toHaveBeenCalled()
  })

  it('lets go of a file that arrives after the run has ended', async () => {
    const cancel = vi.fn()
    let arrive = () => {}
    callOperationTool.mockReturnValue(new Promise((resolve) => (arrive = () => resolve(answersAFile(cancel)))))
    script = (socket) => {
      socket.send(JSON.stringify({ type: 'tool_call', id: 1, name: 'project_list', args: {}, takesFiles: true }))
      socket.send(JSON.stringify({ type: 'result', status: 200, body: { status: 'ok', value: null, files: [] } }))
    }

    await runScript(outside, { source: 'x', operations: ['project-list'] })
    arrive()

    await vi.waitFor(() => expect(cancel).toHaveBeenCalled())
  })

  it('answers a name that is no operation with the way to the right one', async () => {
    script = callsThen([{ name: 'project_lst', args: {} }], (replies) => ({ status: 'ok', value: replies, files: [] }))
    const result = await runScript(outside, { source: 'export default () => tools.project_lst({})' })
    const replies = (result.structuredContent as { value: Array<{ ok: boolean; error: string }> }).value

    expect(callOperationTool).not.toHaveBeenCalled()
    expect(replies[0]).toMatchObject({ ok: false, error: expect.stringContaining('search-operations') })
  })

  it('does not call a name that is no operation any more a change, in a reading script', async () => {
    script = callsThen([{ name: 'project_annotation_list', args: {} }], (replies) => ({ status: 'ok', value: replies, files: [] }))
    const result = await runScript({ ...(outside as object), only: 'read' } as never, { source: 'export default () => tools.project_annotation_list({})' })

    expect(received[0].tools).toContain('project_annotation_list')
    expect((result.content?.[0] as { text: string }).text).not.toContain('since they change or delete')
  })

  it('takes an operation by the name the script calls it by too', async () => {
    script = callsThen([], () => ({ status: 'ok', value: null, files: [] }))
    const result = await runScript(outside, { source: 'x', operations: ['files_browse', 'files-browse', 'project_list'] })
    expect(result.isError).toBeUndefined()
    expect(received[0].tools).toEqual(['files_browse', 'project_list'])
  })

  it('refuses an unknown operation name before the run starts', async () => {
    const result = await runScript(outside, { source: 'x', operations: ['project-lst'] })
    expect(result.isError).toBe(true)
    expect(received).toHaveLength(0)
  })

  it('attaches each file as an MCP resource item in content, not as base64 in structuredContent', async () => {
    script = callsThen([], () => ({ status: 'ok', value: null, files: [{ path: '/workspace/out/deck.pptx', base64: 'UEs=', size: 2 }] }))
    const result = await runScript(outside, { source: 'x' })
    const pptx = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'

    expect(result.content?.[1]).toEqual({ type: 'resource', resource: { uri: 'workspace://script-run/out/deck.pptx', mimeType: pptx, blob: 'UEs=' } })
    expect((result.structuredContent as { files: unknown[] }).files).toEqual([
      { path: '/workspace/out/deck.pptx', size: 2, mimeType: pptx, resource: 'workspace://script-run/out/deck.pptx' },
    ])
    expect((result.content?.[0] as { text: string }).text).toContain('attached as workspace://script-run/out/deck.pptx')
  })

  it('hands a picture the run wrote or returned over as an image the model sees', async () => {
    script = callsThen([], () => ({ status: 'ok', value: null, files: [{ path: '/workspace/files/1/page.png', base64: PNG, size: 16, fetched: true }] }))
    const result = await runScript(outside, { source: 'x' })

    expect(result.content?.[1]).toEqual({ type: 'image', data: PNG, mimeType: 'image/png' })
    expect(linkRunFile).not.toHaveBeenCalled()
    expect((result.content?.[0] as { text: string }).text).toContain('attached below as a picture')
    expect((result.content?.[0] as { text: string }).text).not.toContain('not shown to you')
  })

  it('says how to see a picture a call answered that the script did not return', async () => {
    callOperationTool.mockResolvedValue(withRunFiles({ content: [] }, [runFile('look', 'page.png', 'image/png', 3, new Blob(['png']).stream())]))
    script = callsThen([{ name: 'project_list', args: {} }], () => ({ status: 'ok', value: 'seen', files: [] }))
    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })

    expect((result.content?.[0] as { text: string }).text).toContain('1 picture a call answered is not shown to you')
  })

  it('hands a file that is no picture over as bytes, whatever its name says', async () => {
    const files = [
      { path: '/workspace/out/fake.gif', base64: Buffer.from('not a gif').toString('base64'), size: 9 },
      { path: '/workspace/out/empty.webp', base64: '', size: 0 },
    ]
    script = callsThen([], () => ({ status: 'ok', value: null, files }))
    const result = await runScript(outside, { source: 'x' })

    expect((result.content ?? []).map((block) => block.type)).toEqual(['text', 'resource', 'resource'])
  })

  const CUT_OR_WHOLE: ReadonlyArray<[string, string, string]> = [
    ['png', bytes64(PNG_HEAD), PNG],
    ['jpg', bytes64(JPEG_UP_TO_SCAN, [0x12, 0x34]), bytes64(JPEG_UP_TO_SCAN, [0x12, 0x34, 0xff, 0xd9])],
    ['gif', bytes64('GIF89a', [1, 0, 1, 0]), bytes64('GIF89a', [1, 0, 1, 0, 0x3b])],
    ['webp', bytes64('RIFF', [200, 0, 0, 0], 'WEBPVP8 '), bytes64('RIFF', [8, 0, 0, 0], 'WEBPVP8 ')],
  ]

  it.each(CUT_OR_WHOLE)('shows a whole %s and hands over one that is cut off as a file that says so', async (extension, cut, whole) => {
    const files = [cut, whole].map((base64, at) => ({ path: `/workspace/out/${at}.${extension}`, base64, size: Buffer.from(base64, 'base64').length }))
    script = callsThen([], () => ({ status: 'ok', value: null, files }))
    const result = await runScript(outside, { source: 'x' })

    expect((result.content ?? []).map((block) => block.type)).toEqual(['text', 'resource', 'image'])
    expect((result.content?.[0] as { text: string }).text).toContain('not a complete picture, so not shown')
  })

  it.each([
    ['a motion photo', bytes64(JPEG_UP_TO_SCAN, [0x12, 0xff, 0x00, 0xff, 0xd0, 0xff, 0xd9], 'ftypmp42 moov')],
    ['a maker’s trailer', bytes64(JPEG_UP_TO_SCAN, [0x12, 0xff, 0xd9], 'SEFH SEFT')],
    ['fill bytes before the end', bytes64(JPEG_UP_TO_SCAN, [0x12, 0xff, 0xff, 0xff, 0xd9])],
    ['several scans', bytes64(JPEG_UP_TO_SCAN, [0x12, 0xff, 0xc4, 0x00, 0x03, 0x00, 0xff, 0xda, 0x00, 0x02, 0x34, 0xff, 0xd9])],
  ])('shows a JPEG with %s', async (_what, base64) => {
    script = callsThen([], () => ({ status: 'ok', value: null, files: [{ path: '/workspace/out/site.jpg', base64, size: 40 }] }))

    expect((await runScript(outside, { source: 'x' })).content?.[1]).toMatchObject({ type: 'image' })
  })

  it('takes no thumbnail’s end for the picture’s own', async () => {
    const thumbnail = [0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0xff, 0xd9]
    const base64 = bytes64([0xff, 0xd8, 0xff, 0xe1, 0x00, thumbnail.length + 2], thumbnail, [0xff, 0xda, 0x00, 0x02, 0x12, 0x34])
    script = callsThen([], () => ({ status: 'ok', value: null, files: [{ path: '/workspace/out/cut.jpg', base64, size: 30 }] }))

    expect((await runScript(outside, { source: 'x' })).content?.[1]).toMatchObject({ type: 'resource' })
  })

  it('takes a picture of a call by the type the call declared, whatever its name', async () => {
    script = callsThen([], () => ({ status: 'ok', value: null, files: [{ path: '/workspace/files/1/scan', base64: PNG, size: 16, fetched: true, mimeType: 'image/png' }] }))
    const result = await runScript(outside, { source: 'x' })

    expect(result.content?.[1]).toEqual({ type: 'image', data: PNG, mimeType: 'image/png' })
  })

  it('counts a picture of a call as unseen even when the script drew pictures of its own', async () => {
    callOperationTool.mockResolvedValue(withRunFiles({ content: [] }, [runFile('look', 'page.png', 'image/png', 3, new Blob(['png']).stream()), runFile('plan', 'plan.tiff', 'image/tiff', 3, new Blob(['tif']).stream())]))
    script = callsThen([{ name: 'project_list', args: {} }], () => ({ status: 'ok', value: 'seen', files: [{ path: '/workspace/out/chart.png', base64: PNG, size: 8 }] }))
    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })
    const text = (result.content?.[0] as { text: string }).text

    expect(text).toContain('1 picture a call answered is not shown to you')
    expect(text).toContain('1 image file a call answered is of a kind a script never shows')
  })

  it('gives the script’s own file the room first, and keeps no picture of a call that finds none', async () => {
    const big = Buffer.alloc(MAX_INLINE_FILE_BYTES * 0.7).toString('base64')
    const picture = bytes64(PNG_HEAD, [...Buffer.alloc(1024 * 1024)], PNG_END)
    const files = [
      { path: '/workspace/files/1/page.png', base64: picture, size: 1024 * 1024, fetched: true },
      { path: '/workspace/out/report.docx', base64: big, size: MAX_INLINE_FILE_BYTES * 0.7 },
    ]
    script = callsThen([], () => ({ status: 'ok', value: null, files }))
    const result = await runScript(outside, { source: 'x' })

    expect((result.content ?? []).map((block) => block.type)).toEqual(['text', 'resource'])
    expect((result.content?.[0] as { text: string }).text).toContain('no more room for pictures')
  })

  it('gives two files whose names differ only in an umlaut two addresses', async () => {
    const files = ['Ä', 'Ö'].map((letter) => ({ path: `/workspace/Plan ${letter}.txt`, base64: 'YQ==', size: 1 }))
    script = callsThen([], () => ({ status: 'ok', value: null, files }))
    const result = await runScript(outside, { source: 'x' })
    const uris = (result.content ?? []).flatMap((block) => ('resource' in block ? [block.resource.uri] : []))
    expect(uris.map(decodeURIComponent)).toEqual(['workspace://script-run/Plan Ä.txt', 'workspace://script-run/Plan Ö.txt'])
  })

  it('stages a file a look can draw, small or not, so document-look can see the deck it just made', async () => {
    linkRunFile.mockResolvedValue({ linked: { url: 'https://files.example/deck?sig=1', expiresAt: '2026-12-16T13:00:00Z', stagedFileId: 'f-deck' } })
    script = callsThen([], () => ({
      status: 'ok',
      value: null,
      files: [
        { path: '/workspace/out/deck.pptx', base64: 'UEs=', size: 2 },
        { path: '/workspace/out/rooms.csv', base64: 'YQ==', size: 1 },
      ],
    }))
    const result = await runScript(outside, { source: 'x' })
    const files = (result.structuredContent as { files: Array<Record<string, unknown>> }).files

    expect(linkRunFile).toHaveBeenCalledTimes(1)
    expect(linkRunFile.mock.calls[0]?.[1]).toMatchObject({ name: 'deck.pptx' })
    expect(files[0]).toMatchObject({ resource: 'workspace://script-run/out/deck.pptx', stagedFileId: 'f-deck' })
    expect(files[1]).not.toHaveProperty('stagedFileId')
    expect((result.content?.[0] as { text: string }).text).toContain('look at its pages with document-look `run_file: f-deck`')
    expect(result.content?.[1]).toMatchObject({ type: 'resource', resource: { blob: 'UEs=' } })
  })

  it('links a file past the 4 MiB of base64 a run returns inline, staged for the person', async () => {
    const big = 4 * 1024 * 1024
    linkRunFile.mockResolvedValue({ linked: { url: 'https://files.example/b.pdf?sig=1', expiresAt: '2026-12-16T13:00:00Z', stagedFileId: 'f-1' } })
    script = callsThen([], () => ({
      status: 'ok',
      value: null,
      files: [
        { path: '/workspace/a.csv', base64: 'YQ==', size: 1 },
        { path: '/workspace/b.pdf', base64: 'e'.repeat(big), size: (big / 4) * 3 },
      ],
    }))
    const result = await runScript(outside, { source: 'x' })
    const files = (result.structuredContent as { files: Array<Record<string, unknown>> }).files

    expect(linkRunFile).toHaveBeenCalledTimes(1)
    expect(linkRunFile.mock.calls[0]?.[1]).toMatchObject({ name: 'b.pdf', mimeType: 'application/pdf' })
    expect(files[0]).toMatchObject({ path: '/workspace/a.csv', resource: 'workspace://script-run/a.csv' })
    expect(files[1]).toEqual({
      path: '/workspace/b.pdf',
      size: (big / 4) * 3,
      mimeType: 'application/pdf',
      link: 'https://files.example/b.pdf?sig=1',
      expiresAt: '2026-12-16T13:00:00Z',
      stagedFileId: 'f-1',
    })
    expect(result.content?.[2]).toMatchObject({ type: 'resource_link', uri: 'https://files.example/b.pdf?sig=1', name: 'b.pdf', mimeType: 'application/pdf' })
  })

  it('says how to get a file it could neither attach nor link', async () => {
    const big = 4 * 1024 * 1024
    linkRunFile.mockResolvedValue({ refused: 'Storage quota exceeded' })
    script = callsThen([], () => ({ status: 'ok', value: null, files: [{ path: '/workspace/b.pdf', base64: 'e'.repeat(big + 4), size: 3 * 1024 * 1024 }] }))
    const result = await runScript(outside, { source: 'x' })
    const text = (result.content?.[0] as { text: string }).text

    expect(result.content).toHaveLength(1)
    expect((result.structuredContent as { files: unknown[] }).files[0]).toMatchObject({ path: '/workspace/b.pdf', notReturned: 'Storage quota exceeded' })
    expect(text).toContain('not returned (Storage quota exceeded)')
    expect(text).toContain('document-get `view: download`')
  })

  it('mounts the skills the source names under /workspace/skills/ and returns none of their files', async () => {
    const mounted = [{ path: '/workspace/skills/pptx/scripts/deck.js', base64: 'eA==' }]
    skillsForRun.mockResolvedValue({ files: mounted, skills: ['pptx'], leftOut: { ours: 'it holds no files beside its SKILL.md' } })
    script = callsThen([], () => ({ status: 'ok', value: null, files: [{ path: '/workspace/skills/pptx/scripts/deck.js', base64: 'eQ==', size: 1 }] }))
    const source = 'import { deck } from "/workspace/skills/pptx/scripts/deck.js"; export default () => deck()'
    const result = await runScript(outside, { source })
    const text = (result.content?.[0] as { text: string }).text

    expect(skillsForRun).toHaveBeenCalledWith((outside as { principal: unknown }).principal, source, expect.any(Number))
    expect(received[0]).toMatchObject({ files: mounted })
    expect(result.structuredContent).toMatchObject({ files: [], skills: ['pptx'], skillsLeftOut: { ours: 'it holds no files beside its SKILL.md' } })
    expect(text).toContain('skills in the run: pptx at /workspace/skills/pptx/')
    expect(text).toContain('skill not in the run: ours (it holds no files beside its SKILL.md)')
  })

  it('mounts the design system under /workspace/design/ and returns none of its files, only what the script made', async () => {
    const design = [
      { path: '/workspace/design/design.json', base64: 'e30=' },
      { path: '/workspace/design/fonts/GeneralSans-Regular.ttf', base64: 'dHRm' },
    ]
    designForRun.mockResolvedValue({ files: design, name: 'Büro Berger', revision: 'abcdef0123456789', leftOut: null })
    script = callsThen([], () => ({
      status: 'ok',
      value: null,
      files: [
        ...design.map((file) => ({ ...file, size: 1 })),
        { path: '/workspace/design/design.json', base64: 'e30=', size: 2 },
        { path: '/workspace/out/deck.pptx', base64: 'UEs=', size: 2 },
      ],
    }))
    const result = await runScript(outside, { source: 'x' })
    const text = (result.content?.[0] as { text: string }).text

    expect(received[0]).toMatchObject({ files: design })
    expect((result.structuredContent as { files: Array<{ path: string }> }).files.map((file) => file.path)).toEqual(['/workspace/out/deck.pptx'])
    expect(result.content).toHaveLength(2)
    expect(text).toContain('design system in the run: Büro Berger (r abcdef01) at /workspace/design/')
    expect(text).not.toContain('/workspace/design/design.json (')
  })

  it('names the design system it could not mount', async () => {
    designForRun.mockResolvedValue({ files: [], name: null, revision: null, leftOut: 'the design system could not be read' })
    script = callsThen([], () => ({ status: 'ok', value: null, files: [] }))
    const result = await runScript(outside, { source: 'x' })

    expect((result.content?.[0] as { text: string }).text).toContain('design system not in the run: the design system could not be read')
    expect(result.structuredContent).toMatchObject({ designLeftOut: 'the design system could not be read' })
  })

  it('reports a failed script as an error with its stderr', async () => {
    script = callsThen([], () => ({ status: 'error', value: null, stderr: 'TypeError: x', files: [] }))
    const result = await runScript(outside, { source: 'x' })
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({ status: 'error', stderr: 'TypeError: x' })
  })

  it('says how to keep the other answers when a refused call ended the run', async () => {
    callOperationTool.mockResolvedValueOnce({ content: [{ type: 'text', text: 'ok' }] }).mockResolvedValueOnce({ isError: true, content: [{ type: 'text', text: 'needs room_kind' }] })
    script = callsThen(
      [{ name: 'project_list', args: {} }, { name: 'project_list', args: {} }],
      () => ({ status: 'error', value: null, stderr: 'project_list: needs room_kind\n', files: [] }),
    )
    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })

    expect((result.content?.[0] as { text: string }).text).toContain('Promise.allSettled')
  })

  it.each([
    ['failed elsewhere', 'project_list: needs room_kind\nTypeError: x is undefined\n'],
    ['wrapped it', 'summary failed: project_list: needs room_kind\n'],
  ])('claims no refused call ended a run that caught it and %s', async (_how, stderr) => {
    callOperationTool.mockResolvedValueOnce({ content: [{ type: 'text', text: 'ok' }] }).mockResolvedValueOnce({ isError: true, content: [{ type: 'text', text: 'needs room_kind' }] })
    script = callsThen(
      [{ name: 'project_list', args: {} }, { name: 'project_list', args: {} }],
      () => ({ status: 'error', value: null, stderr: stderr, files: [] }),
    )
    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })

    expect((result.content?.[0] as { text: string }).text).not.toContain('Promise.allSettled')
  })

  it('does not run a script again once it has called an operation, and says which calls ran', async () => {
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: '{}' }], structuredContent: {} })
    script = (socket) => {
      socket.on('message', () => socket.send(JSON.stringify({ type: 'result', status: 503, body: { error: 'browser busy' } })))
      socket.send(JSON.stringify({ type: 'tool_call', id: 0, name: 'project_list', args: {} }))
    }
    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })

    expect(received).toHaveLength(1)
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({ calls: [{ operation: 'project-list', ok: true }] })
    expect((result.content?.[0] as { text: string }).text).toContain('project-list ok')
  })

  it('names the calls that ran when the runner breaks off without a result', async () => {
    callOperationTool.mockResolvedValue({ content: [{ type: 'text', text: '{}' }], structuredContent: {} })
    script = (socket) => {
      socket.on('message', () => socket.close())
      socket.send(JSON.stringify({ type: 'tool_call', id: 0, name: 'project_list', args: {} }))
    }
    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })

    expect(result.isError).toBe(true)
    expect((result.content?.[0] as { text: string }).text).toContain('may have happened')
  })

  it('runs two scripts at a time per person and ends a run its caller cancelled', async () => {
    script = () => {}
    const first = new AbortController()
    const second = new AbortController()
    const running = [runScript(outside, { source: 'x' }, first.signal), runScript(outside, { source: 'x' }, second.signal)]
    await vi.waitFor(() => expect(received).toHaveLength(2))

    const third = await runScript(outside, { source: 'x' })
    expect(third.structuredContent).toMatchObject({ problem: { status: 429, code: 'RATE_LIMITED' } })

    first.abort()
    second.abort()
    const ended = await Promise.all(running)
    expect(ended.map((result) => (result.structuredContent as { problem: { code: string } }).problem.code)).toEqual(['CANCELLED', 'CANCELLED'])
  })

  it('ends a run cancelled before it reached the runner, without opening a socket', async () => {
    const cancelled = new AbortController()
    skillsForRun.mockImplementation(async () => {
      cancelled.abort()
      return { files: [], skills: [], leftOut: {} }
    })
    const uncaught = vi.fn()
    process.on('uncaughtException', uncaught)
    const result = await runScript(outside, { source: 'x' }, cancelled.signal)
    await new Promise((done) => setTimeout(done, 50))
    process.off('uncaughtException', uncaught)

    expect(result.structuredContent).toMatchObject({ problem: { code: 'CANCELLED' } })
    expect(uncaught).not.toHaveBeenCalled()
    expect(received).toHaveLength(0)
  })

  it('names a call still running when the run broke off, since it may be a write', async () => {
    callOperationTool.mockImplementation(() => new Promise(() => undefined))
    script = (socket) => {
      socket.send(JSON.stringify({ type: 'tool_call', id: 0, name: 'project_list', args: {} }))
      void vi.waitFor(() => expect(callOperationTool).toHaveBeenCalled()).then(() => socket.close())
    }
    const result = await runScript(outside, { source: 'x', operations: ['project-list'] })
    const said = (result.content?.[0] as { text: string }).text

    expect(said).toContain('project-list unfinished')
    expect(said).toContain('may have happened')
  })
})
