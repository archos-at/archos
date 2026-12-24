import 'server-only'
import { randomUUID } from 'node:crypto'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { BaseUrlRefused } from '@/lib/llm-credentials/base-url'
import { memberConnectorsAllowed } from '@/lib/organizations/member-connectors'
import { sealAppSecret } from './access'
import { mergeSettings } from './accounts'
import { connectorAddress } from './address'
import { audit, hostOf, keepIcon, mayServeOffice, personOf, readToolsAgain, requireConnection, requireSignedIn, requireUsable, viewNow, viewOf } from './connection'
import { ConnectorAddressError } from './errors'
import { requireConnectors } from './feature'
import { openOutbound } from './outbound'
import { changeOwnConnector, countConnectors, deleteConnector, insertConnector, selectConnections, selectConnectorsAt, selectIcon } from './repository'
import { forgetSignIn } from './signing-in'
import { MAX_CONNECTOR_URL, type ConnectorAdd, type ConnectorList, type ConnectorSettingChange, type ConnectorView } from './wire'

const MAX_CONNECTORS = 50

export async function getConnectorIcon(session: AuthorizedSession, id: string): Promise<{ image: Uint8Array; type: string }> {
  requireConnectors(session)
  const icon = await selectIcon(personOf(session), id)
  if (!icon) throw new NotFoundError('This connector has no icon')
  return icon
}

export async function listConnectors(session: AuthorizedSession): Promise<ConnectorList> {
  requireConnectors(session)
  const [connections, membersMayAdd] = await Promise.all([
    selectConnections(personOf(session)),
    memberConnectorsAllowed(session.organizationId),
  ])
  return {
    connectors: connections.map((connection) => viewOf(session, connection, membersMayAdd)),
    mayAddOwn: membersMayAdd,
    mayAddForOffice: mayServeOffice(session),
  }
}

export function getConnector(session: AuthorizedSession, id: string): Promise<ConnectorView> {
  return viewNow(session, id)
}

function checkedAddress(given: string): string {
  try {
    const address = connectorAddress(given)
    if (address.length <= MAX_CONNECTOR_URL) return address
  } catch (error) {
    if (error instanceof BaseUrlRefused) throw new ConnectorAddressError(error.message)
    throw error
  }
  throw new ConnectorAddressError(`The address is longer than ${MAX_CONNECTOR_URL} characters.`)
}

const wayToSignIn = async ({ organizationId }: AuthorizedSession, id: string, input: ConnectorAdd) => ({
  signIn: input.signIn ?? 'automatic',
  clientId: input.clientId ?? null,
  sealedClientSecret: input.clientSecret ? await sealAppSecret(organizationId, id, input.clientSecret) : null,
})

/** An address the person already has, given with another way to sign in, changes their connector there: its tool settings stay. */
async function changeWayToSignIn(session: AuthorizedSession, url: string, input: ConnectorAdd, request: Request): Promise<ConnectorView | null> {
  const person = personOf(session)
  const id = (await selectConnectorsAt(person, [url])).get(url)
  const [held] = id ? await selectConnections(person, id) : []
  if (!id || held?.connector.ownerUserId !== session.userId) return null
  if (!input.clientId && (input.signIn !== 'key' || held.connector.signIn === 'key')) return null
  await forgetSignIn(person, held)
  await changeOwnConnector(person, id, { name: input.name, ...(await wayToSignIn(session, id, input)) })
  await audit(session, 'connector.sign_in_way_changed', id, { host: hostOf(url) }, request)
  return viewNow(session, id)
}

export async function addConnector(session: AuthorizedSession, input: ConnectorAdd, request: Request): Promise<ConnectorView> {
  requireConnectors(session)
  const forOffice = input.forOffice === true
  if (forOffice && !mayServeOffice(session)) throw new ForbiddenError()
  if (!forOffice && !(await memberConnectorsAllowed(session.organizationId))) {
    throw new ForbiddenError('The office does not let members add connectors of their own.')
  }
  const url = checkedAddress(input.url)
  const changed = forOffice ? null : await changeWayToSignIn(session, url, input, request)
  if (changed) return changed
  if ((await countConnectors(personOf(session), forOffice)) >= MAX_CONNECTORS) {
    throw new ConflictError(`There can be at most ${MAX_CONNECTORS}. Remove one that nobody uses.`, { reason: 'connector-limit' })
  }
  const id = randomUUID()
  const added = await insertConnector({
    id,
    organizationId: session.organizationId,
    ownerUserId: forOffice ? null : session.userId,
    name: input.name,
    url,
    ...(await wayToSignIn(session, id, input)),
    confirmedBy: session.userId,
  })
  if (!added) throw new ConflictError('There is already a connector with this address.', { reason: 'connector-exists' })
  const outbound = openOutbound()
  try {
    await keepIcon(personOf(session), { connector: added, icon: null }, {}, outbound)
  } finally {
    await outbound.close()
  }
  await audit(session, 'connector.added', id, { host: hostOf(url), forOffice: String(forOffice) }, request)
  return viewNow(session, id)
}

export async function removeConnector(session: AuthorizedSession, id: string, request: Request): Promise<void> {
  const connection = await requireConnection(session, id)
  const forOffice = connection.connector.ownerUserId === null
  if (forOffice && !mayServeOffice(session)) throw new ForbiddenError()
  const person = personOf(session)
  await forgetSignIn(person, connection)
  if (!(await deleteConnector(person, id))) throw new NotFoundError('Connector not found')
  await audit(session, 'connector.removed', id, { host: hostOf(connection.connector.url), forOffice: String(forOffice) }, request)
}

export async function refreshConnectorTools(session: AuthorizedSession, id: string): Promise<ConnectorView> {
  const connection = await requireUsable(session, id)
  requireSignedIn(connection)
  await readToolsAgain(personOf(session), connection)
  return viewNow(session, id)
}

export async function changeToolSetting(
  session: AuthorizedSession,
  id: string,
  input: ConnectorSettingChange,
  request: Request,
): Promise<ConnectorView> {
  const connection = await requireConnection(session, id)
  const known = new Set((connection.account?.tools ?? []).map((tool) => tool.name))
  const unknown = input.tools.filter((name) => !known.has(name))
  if (unknown.length > 0) throw new BadRequestError(`${connection.connector.name} has no tool ${unknown.slice(0, 5).join(', ')}.`)
  await mergeSettings(personOf(session), id, Object.fromEntries(input.tools.map((name) => [name, input.setting])))
  await audit(session, 'connector.setting_changed', id, { tools: input.tools.join(', ').slice(0, 500), setting: input.setting }, request)
  return viewNow(session, id)
}
