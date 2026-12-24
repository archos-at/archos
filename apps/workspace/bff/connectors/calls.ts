import 'server-only'
import { setTimeout as pause } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { actingProposalId, actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { BadRequestError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { conversationRecord } from '@/lib/conversations/restricted-use'
import { findProposedChange } from '@/lib/proposals/repository'
import { operationPayloadSchema } from '@/lib/proposals/types'
import { operationScorer } from '@/lib/text/operation-search'
import { accessFor } from './access'
import { claimToolReading } from './accounts'
import { admitConnectorUse, connectorsHere, connectorsSwitchedOff, ownChat } from './chat-use'
import { audit, personOf, reaching, readToolsAgain, requireSignedIn, requireUsable } from './connection'
import { ConnectorNeedsPersonError } from './errors'
import { requireConnectors } from './feature'
import { selectConnections, type Connection, type Person } from './repository'
import { callTool } from './server'
import { misfitOf } from './tool-input'
import { settingOf, verdictOf } from './tool-settings'
import { toolTitleOf } from './tool-title'
import type { ConnectorTool } from './vocabulary'
import { connectorCallSchema, type ConnectorAnswer, type ConnectorCall, type ConnectorFind, type ConnectorFindResponse, type FoundTool } from './wire'

const TOOLS_FRESH_MS = 24 * 60 * 60 * 1000
const FIND_WAITS_MS = 4_000
const DEFAULT_FOUND = 6

const onlyAlone = () =>
  new ForbiddenError('Connectors work only in a chat the person alone reads. Tell them so; do not retry.', { reason: 'connector-chat-not-own' })

async function requireOwnChat(session: AuthorizedSession, conversationId: string): Promise<{ projectId: string | null }> {
  const chat = await ownChat({ ...personOf(session), conversationId })
  if (!chat) throw onlyAlone()
  return chat
}

function requireChatTurn(): string {
  const turn = actingTurn()
  if (!actingReaderIsAgent() || !turn || turn.kind !== 'chat') throw new ForbiddenError('Connectors are used from a chat, by the agent the person talks to.')
  return turn.conversationId
}

const toolsAreFresh = ({ account }: Connection): boolean =>
  account?.status !== 'signed_in' || (account.toolsReadAt !== null && Date.now() - account.toolsReadAt.getTime() < TOOLS_FRESH_MS)

/** A list that is out of date is read again; a slow service finishes that by itself, and the list it had stands in until then. */
async function freshTools(person: Person, connection: Connection): Promise<Connection> {
  const { id } = connection.connector
  if (toolsAreFresh(connection) || !(await claimToolReading(person, id))) return connection
  await Promise.race([readToolsAgain(person, connection).catch(() => undefined), pause(FIND_WAITS_MS)])
  const [now] = await selectConnections(person, id)
  return now ?? connection
}

export async function findConnectorTools(session: AuthorizedSession, input: ConnectorFind): Promise<ConnectorFindResponse> {
  requireConnectors(session)
  const conversationId = requireChatTurn()
  const person = personOf(session)
  const { projectId } = await requireOwnChat(session, conversationId)
  const [connections, here, record] = await Promise.all([
    selectConnections(person, input.connectorId),
    connectorsHere({ ...person, conversationId }),
    conversationRecord(session.organizationId, conversationId, projectId),
  ])
  const on = new Map(here.map((connector) => [connector.id, connector.on]))
  const offered = await Promise.all(
    connections
      .filter(({ connector }) => on.has(connector.id))
      .map(async (connection) => (on.get(connection.connector.id) ? freshTools(person, connection) : connection)),
  )
  const usable = offered.filter(({ connector, account }) => account?.status === 'signed_in' && on.get(connector.id))
  const restricted = readRestricted(record)
  const tools = usable.flatMap(({ connector, account }) =>
    (account?.tools ?? []).flatMap((tool): FoundTool[] => {
      const verdict = verdictOf(settingOf(account?.settings ?? {}, tool), restricted)
      if (verdict === 'hidden') return []
      const { name, title, description, inputSchema, changes } = tool
      return [{ id: connector.id, connector: connector.name, tool: name, title, description, inputSchema, changes, waitsForPerson: verdict === 'asks' }]
    }),
  )
  const listed = toolsFor(tools, input.query ?? '', input.limit ?? DEFAULT_FOUND)
  const shown = new Set(listed)
  return {
    instructions: usable.flatMap(({ connector, account }) =>
      account?.instructions && listed.some(({ id }) => id === connector.id) ? [{ connector: connector.name, text: account.instructions }] : [],
    ),
    tools: listed,
    others: usable.flatMap(({ connector: { id, name } }) => {
      const names = tools.filter((tool) => tool.id === id && !shown.has(tool)).map(({ tool }) => tool)
      return names.length > 0 ? [{ id, connector: name, tools: names }] : []
    }),
    unavailable: offered
      .filter((connection) => !usable.includes(connection))
      .map(({ connector }) => ({ connector: connector.name, why: on.get(connector.id) ? ('signed-out' as const) : ('switched-off-here' as const) })),
  }
}

/** Tools asked for by name come alone. A query that singles none out shows them only where they all fit. */
function toolsFor(tools: FoundTool[], query: string, limit: number): FoundTool[] {
  const words = query.split(/[\s,]+/).filter(Boolean)
  const named = tools.filter(({ tool }) => words.includes(tool))
  if (named.length > 0 && words.every((word) => named.some(({ tool }) => tool === word))) return named
  const ranked = rankedTools(tools, query)
  if (named.length === 0 && ranked.length === 0) return tools.length > limit ? [] : tools
  return [...new Set([...named, ...ranked])].slice(0, limit)
}

function rankedTools(tools: FoundTool[], query: string): FoundTool[] {
  const texts = tools.map((tool) => ({
    tool,
    text: { name: tool.tool, summary: `${tool.connector} ${tool.title ?? ''}`, description: tool.description },
  }))
  const score = operationScorer(query, texts.map(({ text }) => text))
  const hits = texts.map(({ tool, text }) => ({ tool, score: score(text) }))
  if (hits.every((hit) => hit.score === hits[0]?.score)) return []
  return hits
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((hit) => hit.tool)
}

const readRestricted = (record: Awaited<ReturnType<typeof conversationRecord>>): boolean =>
  record.folders.length > 0 || record.otherProjects.length > 0 || record.personalShelf

interface CallStanding {
  conversationId: string
  approved: boolean
}

/** A yes counts for the call that stood on the card and for no other. */
const isCallOnCard = (payload: unknown, asked: { id: string } & ConnectorCall): boolean => {
  const card = operationPayloadSchema.safeParse(payload)
  if (!card.success || card.data.operation !== 'connector-call') return false
  const { params, body } = card.data.input
  const call = connectorCallSchema.safeParse(body)
  return call.success && params?.id === asked.id && isDeepStrictEqual(
    [call.data.tool, call.data.arguments ?? {}],
    [asked.tool, asked.arguments ?? {}],
  )
}

async function standingOf(session: AuthorizedSession, asked: { id: string } & ConnectorCall): Promise<CallStanding> {
  const proposalId = actingProposalId()
  if (actingReaderIsAgent() || !proposalId) return { conversationId: requireChatTurn(), approved: false }
  const proposal = await findProposedChange(session.organizationId, proposalId)
  if (!proposal?.originConversationId || proposal.onBehalfOf !== session.userId) {
    throw new ForbiddenError('Only the person whose chat asked for this call may let it run.', { reason: 'connector-other-call' })
  }
  if (!isCallOnCard(proposal.payload, asked)) throw new ForbiddenError('The person allowed a different call.', { reason: 'connector-other-call' })
  return { conversationId: proposal.originConversationId, approved: true }
}

async function requireTool(person: Person, connection: Connection, name: string): Promise<ConnectorTool> {
  const known = requireSignedIn(connection).tools.find((tool) => tool.name === name)
  const tool = known ?? (await readToolsAgain(person, connection)).find((now) => now.name === name)
  if (!tool) throw new NotFoundError(`${connection.connector.name} has no tool ${name}. connector-tool-find lists what it has.`, { reason: 'connector-tool-gone' })
  return tool
}

export async function callConnectorTool(
  session: AuthorizedSession,
  id: string,
  input: ConnectorCall,
  request: Request,
): Promise<ConnectorAnswer> {
  requireConnectors(session)
  const { conversationId, approved } = await standingOf(session, { id, ...input })
  const person = personOf(session)
  const connection = await requireUsable(session, id)
  const { connector } = connection
  const { projectId } = await requireOwnChat(session, conversationId)
  if ((await connectorsSwitchedOff({ ...person, conversationId })).has(id)) {
    throw new ForbiddenError(`The person switched ${connector.name} off in this chat.`, { reason: 'connector-switched-off' })
  }
  const tool = await requireTool(person, connection, input.tool)
  const given = input.arguments ?? {}
  const setting = settingOf(connection.account?.settings ?? {}, tool)
  const verdict = verdictOf(setting, readRestricted(await conversationRecord(session.organizationId, conversationId, projectId)))
  if (verdict === 'hidden') throw new ForbiddenError(`The person blocked ${toolTitleOf(tool)} at ${connector.name}.`, { reason: 'connector-blocked' })
  const misfit = misfitOf(tool, given)
  if (misfit) throw new BadRequestError(misfit, { reason: 'connector-misfit' })
  if (verdict === 'asks' && !approved) throw new ConnectorNeedsPersonError(`${connector.name}: ${toolTitleOf(tool)}`)
  if (!(await admitConnectorUse({ ...person, conversationId }))) throw onlyAlone()
  const called = (outcome: string) => audit(session, 'connector.called', id, { tool: tool.name, setting, outcome, conversationId }, request)
  try {
    const answer = await reaching(person, connection, (outbound) =>
      callTool(connector.url, accessFor(person, connection), outbound, { tool: tool.name, arguments: given }),
    )
    await called(answer.failed ? 'failed' : 'done')
    return { id, connector: connector.name, tool: tool.name, title: toolTitleOf(tool), ...answer }
  } catch (error) {
    await called('no-answer')
    throw error
  }
}
