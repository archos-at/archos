import 'server-only'
import { setTimeout as pause } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import {
  Client,
  InsufficientScopeError,
  ProtocolError,
  StreamableHTTPClientTransport,
  discoverOAuthProtectedResourceMetadata,
  extractWWWAuthenticateParams,
} from '@modelcontextprotocol/client'
import { z } from 'zod'
import { isRecord } from '@/lib/agent-api/json-record'
import { MAX_OUTSIDE_ANSWER_CHARS } from '@/lib/agent-api/operation'
import { clip, oneLine } from '@/lib/agent-api/print/cell'
import { PRODUCT_NAME } from '@/lib/brand'
import { stripJsonNullBytes } from '@/lib/text/jsonb'
import type { ServerIdentity } from './icon'
import type { Outbound } from './outbound'
import type { Challenge } from './sign-in'
import { schemaWithin } from './tool-input'
import { labelsOf } from './tool-settings'
import type { ConnectorTool } from './vocabulary'

const CONNECT_TIMEOUT_MS = 20_000
const LIST_TIMEOUT_MS = 30_000
const CALL_TIMEOUT_MS = 50_000
const GOODBYE_MS = 2_000
const MAX_TOOLS = 500
const MAX_TOOLS_CHARS = 1_000_000
const MAX_TOOL_NAME = 256
const MAX_TITLE = 200
const MAX_DESCRIPTION = 4_000
const MAX_INSTRUCTIONS = 4_000
const MAX_SCHEMA_CHARS = 40_000

/** How calls to a server prove who they are for. `refused` gets a new token or throws. */
export interface Access {
  readonly token: () => Promise<string | undefined>
  readonly refused: (challenge: Challenge) => Promise<void>
}

export class SignInNeeded extends Error {
  constructor(readonly challenge: Challenge = {}) {
    super('The server wants a sign-in')
  }
}

export const ANONYMOUS: Access = {
  token: async () => undefined,
  refused: async (challenge) => {
    throw new SignInNeeded(challenge)
  },
}

const ifReadable = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined)

const listedToolSchema = z.object({
  name: z.string().min(1).max(MAX_TOOL_NAME),
  title: ifReadable(z.string()),
  description: ifReadable(z.string()),
  inputSchema: ifReadable(z.record(z.string(), z.unknown())),
  annotations: ifReadable(
    z.object({ title: ifReadable(z.string()), readOnlyHint: ifReadable(z.boolean()), destructiveHint: ifReadable(z.boolean()) }),
  ),
  _meta: ifReadable(z.record(z.string(), z.unknown())),
})

function toolOf(listing: unknown): ConnectorTool | null {
  const tool = listedToolSchema.safeParse(listing).data
  if (!tool) return null
  const title = oneLine(tool.title ?? tool.annotations?.title ?? '')
  return stripJsonNullBytes({
    name: tool.name,
    title: title ? clip(title, MAX_TITLE) : null,
    description: clip(tool.description?.trim() ?? '', MAX_DESCRIPTION),
    inputSchema: schemaWithin(tool.inputSchema ?? { type: 'object' }, MAX_SCHEMA_CHARS),
    ...labelsOf(tool),
  })
}

async function withServer<T>(url: string, access: Access, outbound: Outbound, run: (client: Client) => Promise<T>): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    fetch: outbound.fetch,
    authProvider: {
      token: access.token,
      onUnauthorized: ({ response }) => access.refused(extractWWWAuthenticateParams(response)),
    },
  })
  const client = new Client({ name: PRODUCT_NAME, version: '1.0.0' }, { capabilities: {} })
  try {
    await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS })
    return await run(client)
  } finally {
    await Promise.race([transport.terminateSession().catch(() => undefined), pause(GOODBYE_MS)])
    await client.close().catch(() => undefined)
  }
}

export interface ServerReading {
  tools: ConnectorTool[]
  instructions: string | null
  server: ServerIdentity
}

const toolsPageSchema = z.object({ tools: z.array(z.unknown()), nextCursor: ifReadable(z.string()) })

async function* uncheckedListings(client: Client): AsyncGenerator<unknown> {
  if (!client.getServerCapabilities()?.tools) return
  const options = { timeout: LIST_TIMEOUT_MS, signal: AbortSignal.timeout(LIST_TIMEOUT_MS) }
  let cursor: string | undefined
  for (;;) {
    const { tools, nextCursor } = await client.request({ method: 'tools/list', params: cursor === undefined ? {} : { cursor } }, toolsPageSchema, options)
    yield* tools
    if (nextCursor === undefined || nextCursor === cursor) return
    cursor = nextCursor
  }
}

export function readTools(url: string, access: Access, outbound: Outbound): Promise<ServerReading> {
  return withServer(url, access, outbound, async (client) => {
    const tools = new Map<string, ConnectorTool>()
    let room = MAX_TOOLS_CHARS
    for await (const listing of uncheckedListings(client)) {
      const tool = toolOf(listing)
      if (!tool) continue
      room -= JSON.stringify(tool).length
      if (room < 0 || tools.size === MAX_TOOLS) break
      tools.set(tool.name, tool)
    }
    const { icons, websiteUrl } = client.getServerVersion() ?? {}
    const instructions = stripJsonNullBytes(clip(client.getInstructions()?.trim() ?? '', MAX_INSTRUCTIONS)) || null
    return { tools: [...tools.values()], instructions, server: { icons, websiteUrl } }
  })
}

const blockTextSchema = z
  .union([
    z.object({ type: z.literal('text'), text: z.string() }).transform(({ text }) => text),
    z.object({ type: z.literal('resource_link'), name: z.string(), uri: z.string() }).transform(({ name, uri }) => `${name}: ${uri}`),
    z.object({ type: z.literal('resource'), resource: z.object({ text: z.string() }) }).transform(({ resource }) => resource.text),
    z.object({ type: z.literal('resource'), resource: z.object({ uri: z.string() }) }).transform(({ resource }) => `[file: ${resource.uri}]`),
    z.object({ type: z.string(), mimeType: z.string() }).transform(({ type, mimeType }) => `[${type}: ${mimeType}, not shown]`),
    z.object({ type: z.string() }).transform(({ type }) => `[${type}, not shown]`),
  ])
  .catch('')

const callResultSchema = z.object({
  content: z.array(blockTextSchema).catch([]),
  structuredContent: z.unknown().optional(),
  isError: z.unknown().optional(),
})

export interface ServerAnswer {
  text: string
  failed: boolean
  cut: boolean
}

function valueIn(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function alreadySaid(texts: readonly string[], data: unknown): boolean {
  const values = texts.map(valueIn)
  const wrappedInResult = isRecord(data) && Object.keys(data).join() === 'result' ? [data.result] : []
  return [data, ...wrappedInResult].some((meant) => [...texts, ...values, texts, values].some((told) => isDeepStrictEqual(told, meant)))
}

function answerOf({ content, structuredContent: data, isError }: z.infer<typeof callResultSchema>): ServerAnswer {
  const texts = content.filter(Boolean)
  const unsaid = (data ?? null) !== null && (texts.length === 0 || !alreadySaid(texts, data))
  const text = [...texts, ...(unsaid ? [JSON.stringify(data)] : [])].join('\n\n')
  return { text: stripJsonNullBytes(clip(text, MAX_OUTSIDE_ANSWER_CHARS)), failed: isError === true, cut: text.length > MAX_OUTSIDE_ANSWER_CHARS }
}

const refusal = (said: string): ServerAnswer => ({ text: stripJsonNullBytes(clip(said, MAX_DESCRIPTION)), failed: true, cut: false })

export function callTool(
  url: string,
  access: Access,
  outbound: Outbound,
  call: { tool: string; arguments: Record<string, unknown> },
): Promise<ServerAnswer> {
  return withServer(url, access, outbound, async (client) => {
    try {
      const options = { timeout: CALL_TIMEOUT_MS, maxTotalTimeout: CALL_TIMEOUT_MS }
      return answerOf(await client.request({ method: 'tools/call', params: { name: call.tool, arguments: call.arguments } }, callResultSchema, options))
    } catch (error) {
      if (error instanceof ProtocolError) return refusal(error.message)
      if (error instanceof InsufficientScopeError) return refusal('The sign-in does not cover this.')
      throw error
    }
  })
}

/** Some servers list their tools to anybody and ask for the sign-in only when one is called. */
export async function announcesSignIn(url: string, outbound: Outbound): Promise<boolean> {
  try {
    const metadata = await discoverOAuthProtectedResourceMetadata(url, {}, outbound.fetch)
    return (metadata.authorization_servers?.length ?? 0) > 0
  } catch {
    return false
  }
}
