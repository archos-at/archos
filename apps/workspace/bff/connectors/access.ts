import 'server-only'
import { ConnectorSignInError, ConnectorUnreachableError } from './errors'
import { openOutbound } from './outbound'
import { claimRenewal, markExpired, releaseRenewal, replaceSignIn } from './accounts'
import { selectConnections, type Connection, type Person } from './repository'
import { seal, unseal } from './sealed'
import { type Access, SignInNeeded } from './server'
import { renewSignIn, revokeSignIn, SignInLapsed, type RegisteredApp, type SignInRecord } from './sign-in'

const RENEW_AHEAD_MS = 30_000
const RENEWAL_TIMEOUT_MS = 15_000
const RENEWAL_POLL_MS = 300
const RENEWAL_POLLS = 60

const signInHolder = (person: Person, connectorId: string): string => `connector:${connectorId}:${person.userId}`
const appHolder = (connectorId: string): string => `connector:${connectorId}:app`

export const sealSignIn = (person: Person, connectorId: string, record: SignInRecord): Promise<string> =>
  seal(person.organizationId, signInHolder(person, connectorId), JSON.stringify(record))

export async function openSignIn(person: Person, connectorId: string, sealed: string): Promise<SignInRecord> {
  return JSON.parse(await unseal(person.organizationId, signInHolder(person, connectorId), sealed)) as SignInRecord
}

export const sealAppSecret = (organizationId: string, connectorId: string, secret: string): Promise<string> =>
  seal(organizationId, appHolder(connectorId), secret)

export async function appOf({ connector }: Connection): Promise<RegisteredApp | null> {
  if (!connector.clientId) return null
  const clientSecret = connector.sealedClientSecret
    ? await unseal(connector.organizationId, appHolder(connector.id), connector.sealedClientSecret)
    : null
  return { clientId: connector.clientId, clientSecret }
}

async function storedSignIn(person: Person, connectorId: string): Promise<{ sealed: string; record: SignInRecord }> {
  const [now] = await selectConnections(person, connectorId)
  const sealed = now?.account?.sealedSignIn
  if (!sealed) throw new SignInNeeded()
  return { sealed, record: await openSignIn(person, connectorId, sealed) }
}

/** A renewal is seen to its end on a connection of its own: one cut off after the service spent the renewal token ends the sign-in. */
async function renewAtService(person: Person, connection: Connection, held: { sealed: string; record: SignInRecord }): Promise<SignInRecord> {
  const { id } = connection.connector
  const app = await appOf(connection)
  const outbound = openOutbound()
  try {
    const next = await renewSignIn(held.record, app, (url, init) => outbound.fetch(url, { ...init, signal: AbortSignal.timeout(RENEWAL_TIMEOUT_MS) }))
    if (await replaceSignIn(person, id, held.sealed, await sealSignIn(person, id, next))) return next
    await revokeSignIn(next, app, outbound.fetch)
    return (await storedSignIn(person, id)).record
  } finally {
    await outbound.close()
  }
}

async function renewed(person: Person, connection: Connection, spent: string): Promise<SignInRecord> {
  const { connector } = connection
  for (let poll = 0; poll < RENEWAL_POLLS; poll += 1) {
    const claimed = await claimRenewal(person, connector.id)
    const stored = await storedSignIn(person, connector.id)
    if (stored.record.tokens?.access_token !== spent) {
      if (claimed) await releaseRenewal(person, connector.id)
      return stored.record
    }
    if (!claimed) {
      await new Promise((resolve) => setTimeout(resolve, RENEWAL_POLL_MS))
      continue
    }
    try {
      return await renewAtService(person, connection, stored)
    } catch (error) {
      await releaseRenewal(person, connector.id)
      if (error instanceof SignInLapsed) throw new SignInNeeded()
      throw error
    }
  }
  throw new ConnectorUnreachableError(connector.name)
}

/** The person's own sign-in, renewed when it has run out. */
export function accessFor(person: Person, connection: Connection): Access {
  const { connector, account } = connection
  let record: Promise<SignInRecord> | null = account?.sealedSignIn ? openSignIn(person, connector.id, account.sealedSignIn) : null
  let renewedAhead = false
  const renew = async (spent: SignInRecord) => {
    record = renewed(person, connection, spent.tokens?.access_token ?? '')
    return record
  }
  return {
    token: async () => {
      const current = await record
      if (!current) return undefined
      if (current.key) return current.key
      const runsOut = current.expiresAt !== undefined && current.expiresAt - RENEW_AHEAD_MS < Date.now()
      if (!runsOut || renewedAhead || !current.tokens?.refresh_token) return current.tokens?.access_token
      renewedAhead = true
      return (await renew(current)).tokens?.access_token
    },
    refused: async (challenge) => {
      const current = await record
      if (!current?.tokens?.refresh_token) throw new SignInNeeded(challenge)
      await renew(current)
    },
  }
}

export async function expired(person: Person, connection: Connection): Promise<ConnectorSignInError> {
  await markExpired(person, connection.connector.id)
  return new ConnectorSignInError(connection.connector.name)
}
