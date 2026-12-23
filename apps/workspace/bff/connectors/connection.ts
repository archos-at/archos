import 'server-only'
import { IssuerMismatchError, SdkHttpError } from '@modelcontextprotocol/client'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { ApiError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent, type AuditMetadata } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ORG_PERMISSIONS, hasPermission } from '@/lib/authz/permissions'
import { BaseUrlRefused } from '@/lib/llm-credentials/base-url'
import { memberConnectorsAllowed } from '@/lib/organizations/member-connectors'
import { accessFor, expired } from './access'
import { saveTools } from './accounts'
import { ConnectorAddressError, ConnectorIssuerError, ConnectorSignInError, ConnectorUnreachableError, foundIn } from './errors'
import { requireConnectors } from './feature'
import { findIcon, type ServerIdentity } from './icon'
import { openOutbound, type Outbound } from './outbound'
import { iconPathOf, isPaused, saveIcon, selectConnections, type Connection, type Person } from './repository'
import { SignInNeeded, readTools, type ServerReading } from './server'
import { settingOf } from './tool-settings'
import type { ConnectorTool } from './vocabulary'
import type { ConnectorView } from './wire'

const ICON_FRESH_MS = 30 * 24 * 60 * 60 * 1000

export const personOf = (session: AuthorizedSession): Person => ({ organizationId: session.organizationId, userId: session.userId })

export const mayServeOffice = (session: AuthorizedSession): boolean => hasPermission(session, ORG_PERMISSIONS.settingsManage)

export const hostOf = (url: string): string => new URL(url).host

function addressWithoutKey(url: string, manages: boolean): string {
  const { origin, pathname, search } = new URL(url)
  return search && (!manages || actingReaderIsAgent()) ? `${origin}${pathname}` : url
}

export function viewOf(session: AuthorizedSession, connection: Connection, membersMayAdd: boolean): ConnectorView {
  const { connector, account } = connection
  const forOffice = connector.ownerUserId === null
  const mayRemove = !forOffice || mayServeOffice(session)
  return {
    id: connector.id,
    name: connector.name,
    icon: iconPathOf(connector.id, connection.icon?.version),
    url: addressWithoutKey(connector.url, mayRemove),
    forOffice,
    signIn: connector.signIn,
    status: account?.status ?? 'signed_out',
    mayRemove,
    paused: isPaused(connector, membersMayAdd),
    toolsReadAt: account?.toolsReadAt?.toISOString() ?? null,
    tools: (account?.tools ?? []).map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      group: tool.group,
      changes: tool.changes,
      overwrites: tool.overwrites,
      setting: settingOf(account?.settings ?? {}, tool),
    })),
  }
}

export async function requireConnection(session: AuthorizedSession, id: string): Promise<Connection> {
  requireConnectors(session)
  const [connection] = await selectConnections(personOf(session), id)
  if (!connection) throw new NotFoundError('Connector not found')
  return connection
}

export async function requireUsable(session: AuthorizedSession, id: string): Promise<Connection> {
  const connection = await requireConnection(session, id)
  if (isPaused(connection.connector, await memberConnectorsAllowed(session.organizationId))) {
    throw new ForbiddenError('The office does not let members use connectors of their own.', { reason: 'connector-paused' })
  }
  return connection
}

export const viewNow = async (session: AuthorizedSession, id: string): Promise<ConnectorView> =>
  viewOf(session, await requireConnection(session, id), await memberConnectorsAllowed(session.organizationId))

type ConnectorAuditAction =
  | 'connector.added'
  | 'connector.removed'
  | 'connector.signed_in'
  | 'connector.signed_out'
  | 'connector.setting_changed'
  | 'connector.called'

export function audit(
  session: AuthorizedSession,
  action: ConnectorAuditAction,
  connectorId: string,
  metadata: AuditMetadata,
  request?: Request,
): Promise<void> {
  return recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action,
    targetType: 'connector',
    targetId: connectorId,
    metadata,
    ...(request ? { request } : {}),
  })
}

export async function reaching<T>(person: Person, connection: Connection, run: (outbound: Outbound) => Promise<T>): Promise<T> {
  const outbound = openOutbound()
  try {
    return await run(outbound)
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (foundIn(error, SignInNeeded) || foundIn(error, SdkHttpError)?.status === 401) throw await expired(person, connection)
    const refused = foundIn(error, BaseUrlRefused)
    if (refused) throw new ConnectorAddressError(refused.message)
    if (foundIn(error, IssuerMismatchError)) throw new ConnectorIssuerError(connection.connector.name)
    console.warn(`[connectors] ${hostOf(connection.connector.url)} failed: ${error instanceof Error ? error.name : 'unknown'}`)
    throw new ConnectorUnreachableError(connection.connector.name)
  } finally {
    await outbound.close()
  }
}

export async function keepIcon(person: Person, { connector, icon }: Pick<Connection, 'connector' | 'icon'>, server: ServerIdentity, outbound: Outbound): Promise<void> {
  const fresh = icon !== null && Date.now() - icon.lookedAt.getTime() < ICON_FRESH_MS
  if (fresh && (icon.namedByServer || !server.icons?.length)) return
  try {
    await saveIcon(person, connector.id, await findIcon(connector.url, server, outbound))
  } catch (error) {
    console.warn(`[connectors] no icon kept for ${hostOf(connector.url)}: ${error instanceof Error ? error.name : 'unknown'}`)
  }
}

export async function storeTools(person: Person, connection: Connection, { server, ...read }: ServerReading, outbound: Outbound): Promise<void> {
  await saveTools(person, connection.connector.id, read)
  await keepIcon(person, connection, server, outbound)
}

export async function readToolsAgain(person: Person, connection: Connection): Promise<ConnectorTool[]> {
  return reaching(person, connection, async (outbound) => {
    const read = await readTools(connection.connector.url, accessFor(person, connection), outbound)
    await storeTools(person, connection, read, outbound)
    return read.tools
  })
}

export function requireSignedIn(connection: Connection): NonNullable<Connection['account']> {
  if (connection.account?.status !== 'signed_in') throw new ConnectorSignInError(connection.connector.name)
  return connection.account
}
