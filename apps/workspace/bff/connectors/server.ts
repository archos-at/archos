import 'server-only'
import { setTimeout as pause } from 'node:timers/promises'
import {
  Client,
  InsufficientScopeError,
  ProtocolError,
  StreamableHTTPClientTransport,
  discoverOAuthProtectedResourceMetadata,
  extractWWWAuthenticateParams,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/client'
import { clip, oneLine } from '@/lib/agent-api/print/cell'
import { PRODUCT_NAME } from '@/lib/brand'
import { stripJsonNullBytes } from '@/lib/text/jsonb'
import type { ServerIdentity } from './icon'
import type { Outbound } from './outbound'
import type { Challenge } from './sign-in'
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
export const MAX_ANSWER_CHARS = 30_000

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

function toolOf(tool: Tool): ConnectorTool {
  const title = oneLine(tool.title ?? tool.annotations?.title ?? '')
  const small = JSON.stringify(tool.inputSchema).length <= MAX_SCHEMA_CHARS
  return stripJsonNullBytes({
    name: tool.name,
    title: title ? clip(title, MAX_TITLE) : null,
    description: clip(tool.description?.trim() ?? '', MAX_DESCRIPTION),
    inputSchema: small ? { ...tool.inputSchema } : { type: 'object' },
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

export function readTools(url: string, access: Access, outbound: Outbound): Promise<ServerReading> {
  return withServer(url, access, outbound, async (client) => {
    const listed = await client.listTools({}, { timeout: LIST_TIMEOUT_MS, signal: AbortSignal.timeout(LIST_TIMEOUT_MS) })
    const tools = new Map<string, ConnectorTool>()
    let room = MAX_TOOLS_CHARS
    for (const listing of listed.tools) {
      const tool = toolOf(listing)
      room -= JSON.stringify(tool).length
      if (room < 0 || tools.size === MAX_TOOLS) break
      if (tool.name.length <= MAX_TOOL_NAME) tools.set(tool.name, tool)
    }
    const { icons, websiteUrl } = client.getServerVersion() ?? {}
    const instructions = stripJsonNullBytes(clip(client.getInstructions()?.trim() ?? '', MAX_INSTRUCTIONS)) || null
    return { tools: [...tools.values()], instructions, server: { icons, websiteUrl } }
  })
}

function blockText(block: CallToolResult['content'][number]): string {
  if (block.type === 'text') return block.text
  if (block.type === 'resource_link') return `${block.name}: ${block.uri}`
  if (block.type === 'resource') return 'text' in block.resource ? block.resource.text : `[file: ${block.resource.uri}]`
  return `[${block.type}: ${block.mimeType}, not shown]`
}

export interface ServerAnswer {
  text: string
  failed: boolean
  cut: boolean
}

function answerOf(result: CallToolResult): ServerAnswer {
  const said = result.content.map(blockText).filter(Boolean).join('\n\n')
  const text = said || (result.structuredContent ? JSON.stringify(result.structuredContent) : '')
  return { text: stripJsonNullBytes(clip(text, MAX_ANSWER_CHARS)), failed: result.isError === true, cut: text.length > MAX_ANSWER_CHARS }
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
      return answerOf((await client.callTool({ name: call.tool, arguments: call.arguments }, options)) as CallToolResult)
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
