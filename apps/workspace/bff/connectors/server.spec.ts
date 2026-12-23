/**
 * @vitest-environment node
 */
import type { Tool } from '@modelcontextprotocol/server'
import { describe, expect, it } from 'vitest'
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
  const read = async (tools: readonly Tool[]) => (await readTools(SERVICE_URL, ANONYMOUS, outboundOf(outsideService({ signIn: false, tools })))).tools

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
