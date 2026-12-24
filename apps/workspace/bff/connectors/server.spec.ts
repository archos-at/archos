/**
 * @vitest-environment node
 */
import type { Tool } from '@modelcontextprotocol/server'
import { describe, expect, it } from 'vitest'
import { MAX_OUTSIDE_ANSWER_CHARS } from '@/lib/agent-api/operation'
import { foundIn } from './errors'
import { uncompressed } from './outbound'
import { SERVICE_URL, outsideService } from './outside-service.fixtures'
import { ANONYMOUS, SignInNeeded, announcesSignIn, callTool, readTools } from './server'

const outboundOf = (service: ReturnType<typeof outsideService>) => ({ fetch: service.fetch, close: async () => undefined })

describe('an MCP server', () => {
  it('gives its tools with the group they belong to', async () => {
    const service = outsideService({ signIn: false })
    const { tools } = await readTools(SERVICE_URL, ANONYMOUS, outboundOf(service))
    expect(tools.map(({ name, title, group, overwrites }) => [name, title, group, overwrites])).toEqual([
      ['search_files', 'Search files', 'read', false],
      ['share_file', 'Share file', 'write', false],
      ['delete_file', null, 'write', true],
      ['fails', null, 'read', false],
    ])
    expect(tools[0].inputSchema).toMatchObject({ properties: { query: { type: 'string' } }, required: ['query'] })
  })

  it('answers a call as text and says when it did not work', async () => {
    const service = outsideService({ signIn: false })
    const call = (tool: string, given: Record<string, unknown>) =>
      callTool(SERVICE_URL, ANONYMOUS, outboundOf(service), { tool, arguments: given })
    expect(await call('search_files', { query: 'plan' })).toEqual({ text: 'Einreichplan.pdf', failed: false, cut: false })
    expect(await call('fails', {})).toEqual({ text: 'Quota used up', failed: true, cut: false })
    expect((await call('no_such_tool', {})).failed).toBe(true)
    expect(service.calls).toEqual([{ tool: 'search_files', given: { query: 'plan' } }])
  })

  describe('answers a call with', () => {
    const answer = async (result: unknown) => {
      const service = outsideService({ signIn: false, answer: result })
      return (await callTool(SERVICE_URL, ANONYMOUS, outboundOf(service), { tool: 'search_files', arguments: { query: 'x' } })).text
    }
    const text = (said: string) => ({ type: 'text', text: said })
    const tasks = { tasks: [{ id: 't1', due: '2027-05-03' }] }

    it('data beside a sentence: both are kept', async () => {
      expect(await answer({ content: [text('Found 1 task.')], structuredContent: tasks })).toBe(`Found 1 task.\n\n${JSON.stringify(tasks)}`)
      expect(await answer({ content: [], structuredContent: { result: [] } })).toBe('{"result":[]}')
    })

    it.each([
      ['as JSON', [JSON.stringify(tasks, null, 2)], tasks],
      ['with its keys in another order', ['{"b":2,"a":1}'], { a: 1, b: 2 }],
      ['wrapped, a text', ['42'], { result: '42' }],
      ['wrapped, a list of texts', ['Plan A', 'Plan B'], { result: ['Plan A', 'Plan B'] }],
      ['wrapped, a list of records', ['{"id":1}', '{"id":2}'], { result: [{ id: 1 }, { id: 2 }] }],
    ])('data the text already says, %s: it is said once', async (_how, said, structuredContent) => {
      expect(await answer({ content: said.map(text), structuredContent })).toBe(said.join('\n\n'))
    })

    it('data of a kind the protocol does not name, after the call ran', async () => {
      expect(await answer({ content: [text('Created.')], structuredContent: [1, 2] })).toBe('Created.\n\n[1,2]')
      expect(await answer({ content: null, structuredContent: null, isError: null })).toBe('')
    })

    it('a long page whole, and says where one is cut', async () => {
      const call = (length: number) =>
        callTool(SERVICE_URL, ANONYMOUS, outboundOf(outsideService({ signIn: false, answer: { content: [text('x'.repeat(length))] } })), { tool: 'a', arguments: {} })
      expect(await call(MAX_OUTSIDE_ANSWER_CHARS)).toMatchObject({ text: 'x'.repeat(MAX_OUTSIDE_ANSWER_CHARS), cut: false })
      const cut = await call(MAX_OUTSIDE_ANSWER_CHARS + 1)
      expect(cut.text.length).toBeLessThanOrEqual(MAX_OUTSIDE_ANSWER_CHARS)
      expect(cut.cut).toBe(true)
    })

    it('blocks of every kind, also one nobody knows yet', async () => {
      const content = [
        text('Done.'),
        { type: 'resource_link', name: 'Plan', uri: 'https://x.example.org/plan' },
        { type: 'resource', resource: { uri: 'file:///a.txt', text: 'Inside' } },
        { type: 'resource', resource: { uri: 'file:///b.bin', blob: 'AA==' } },
        { type: 'image', data: 'AA==', mimeType: 'image/png' },
        { type: 'hologram', shape: 'cube' },
        'loose',
      ]
      const said = 'Done.|Plan: https://x.example.org/plan|Inside|[file: file:///b.bin]|[image: image/png, not shown]|[hologram, not shown]'
      expect((await answer({ content })).split('\n\n')).toEqual(said.split('|'))
    })
  })

  it('says that it wants a sign-in, and where', async () => {
    const service = outsideService()
    const refused = await readTools(SERVICE_URL, ANONYMOUS, outboundOf(service)).catch((error: unknown) => error)
    const needed = foundIn(refused, SignInNeeded)
    expect(needed?.challenge).toMatchObject({ scope: 'files' })
    expect(needed?.challenge.resourceMetadataUrl?.toString()).toBe('https://service.example/.well-known/oauth-protected-resource/mcp')
  })

  it('is asked about its sign-in even when it lists its tools to anybody', async () => {
    const open = outsideService({ signIn: false })
    const lists = outsideService({ listsToAnybody: true })
    expect((await readTools(SERVICE_URL, ANONYMOUS, outboundOf(lists))).tools).toHaveLength(4)
    expect(await announcesSignIn(SERVICE_URL, outboundOf(lists))).toBe(true)
    expect(await announcesSignIn(SERVICE_URL, outboundOf(open))).toBe(false)
  })

  const listing = (more: Partial<Tool>): Tool => ({ name: 'odd', inputSchema: { type: 'object' }, ...more })
  const read = async (tools: readonly unknown[]) => (await readTools(SERVICE_URL, ANONYMOUS, outboundOf(outsideService({ signIn: false, tools })))).tools

  it('reads every page of a list, and stops where a page leads to itself', async () => {
    const pages: Record<string, unknown> = {
      first: { tools: [listing({ name: 'a' })], nextCursor: 'second' },
      second: { tools: [listing({ name: 'b' })], nextCursor: 'second' },
    }
    const service = outsideService({ signIn: false })
    const paged: typeof service.fetch = async (url, init) => {
      const asked = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
      if (asked.method !== 'tools/list') return service.fetch(url, init)
      return Response.json({ jsonrpc: '2.0', id: asked.id, result: pages[asked.params?.cursor ?? 'first'] })
    }
    const { tools } = await readTools(SERVICE_URL, ANONYMOUS, { fetch: paged, close: async () => undefined })
    expect(tools.map(({ name }) => name)).toEqual(['a', 'b'])
  })

  it.each([
    ['no schema', { inputSchema: undefined }],
    ['a schema without a type', { inputSchema: {} }],
    ['a list of required fields that is null', { inputSchema: { type: 'object', required: null } }],
    ['a description, a title and labels that are null', { description: null, title: null, annotations: null, outputSchema: null, _meta: null }],
  ])('keeps a tool with %s, and asks before it runs', async (_what, odd) => {
    const tools = await read([listing({ name: 'good' }), { ...listing({}), ...odd }])
    expect(tools.map(({ name, changes, title, description }) => [name, changes, title, description])).toEqual([
      ['good', true, null, ''],
      ['odd', true, null, ''],
    ])
  })

  it('leaves out only the entry that names no tool', async () => {
    expect((await read([{ inputSchema: {} }, null, listing({ name: 'good' })])).map(({ name }) => name)).toEqual(['good'])
  })

  it('reads a pattern that names control characters, and drops only a real one', async () => {
    const pattern = '^[^\\u0000-\\u001f]*$'
    const [tool] = await read([listing({ description: 'a\u0000b', inputSchema: { type: 'object', properties: { name: { type: 'string', pattern } } } })])
    expect(tool.inputSchema).toMatchObject({ properties: { name: { pattern } } })
    expect(tool.description).toBe('ab')
  })

  it('cuts a long description at a whole character', async () => {
    const [tool] = await read([listing({ description: `${'x'.repeat(3_998)}😀 and more` })])
    expect(tool.description.isWellFormed()).toBe(true)
    expect(tool.description.length).toBeLessThanOrEqual(4_000)
  })

  it('stops reading a list that grows without end', async () => {
    const heavy = Array.from({ length: 60 }, (_, index) => listing({ name: `tool-${index}`, inputSchema: { type: 'object', note: 'x'.repeat(30_000) } }))
    const tools = await read(heavy)
    expect(tools.length).toBeGreaterThan(20)
    expect(JSON.stringify(tools).length).toBeLessThan(1_100_000)
  })
})

describe('an answer that arrives packed', () => {
  it('is not read: how large it is inside, nobody knows', () => {
    expect(() => uncompressed(new Response('x', { headers: { 'content-encoding': 'br' } }))).toThrow('br')
    expect(uncompressed(new Response('x', { headers: { 'content-encoding': 'identity' } })).ok).toBe(true)
    expect(uncompressed(new Response('x')).ok).toBe(true)
  })
})
