import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { OAuthErrorCode, SdkHttpError } from '@modelcontextprotocol/client'
import { ApiError, BadRequestError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { appOf, openSignIn, sealSignIn } from './access'
import { findPending, forgetPending, saveAccount, saveSignIn, takePending, takeSignIn } from './accounts'
import { audit, hostOf, personOf, reaching, readToolsAgain, requireConnection, requireUsable, storeTools, viewNow } from './connection'
import { ConnectorAppRefusedError, ConnectorIssuerError, ConnectorSignInError, foundIn } from './errors'
import { requireConnectors } from './feature'
import { openOutbound, type Outbound } from './outbound'
import { selectConnections, type Connection, type Person } from './repository'
import { ANONYMOUS, SignInNeeded, announcesSignIn, readTools, type ServerReading } from './server'
import { finishSignIn, OtherSignInNeeded, refusesApp, revokeSignIn, startSignIn, type Challenge } from './sign-in'
import type { ConnectorCallback, ConnectorSignInRequest, ConnectorSignInResponse, ConnectorView } from './wire'

const PENDING_SIGN_IN_MS = 10 * 60 * 1000

export async function forgetSignIn(person: Person, connection: Connection): Promise<void> {
  const sealed = await takeSignIn(person, connection.connector.id)
  if (!sealed) return
  const outbound = openOutbound()
  try {
    await revokeSignIn(await openSignIn(person, connection.connector.id, sealed), await appOf(connection), outbound.fetch)
  } catch (error) {
    console.warn(`[connectors] could not revoke at ${hostOf(connection.connector.url)}: ${error instanceof Error ? error.name : 'unknown'}`)
  } finally {
    await outbound.close()
  }
}

const hashOf = (state: string): string => createHash('sha256').update(state).digest('hex')

type FirstLook = { read: ServerReading } | { challenge: Challenge }

async function lookWithoutSignIn(url: string, outbound: Outbound): Promise<FirstLook> {
  try {
    const read = await readTools(url, ANONYMOUS, outbound)
    return (await announcesSignIn(url, outbound)) ? { challenge: {} } : { read }
  } catch (error) {
    const needed = foundIn(error, SignInNeeded)
    if (needed) return { challenge: needed.challenge }
    throw error
  }
}

const refusesKey = (error: unknown): boolean =>
  foundIn(error, SignInNeeded) !== null || [401, 403].includes(foundIn(error, SdkHttpError)?.status ?? 0)

export async function beginConnectorSignIn(
  session: AuthorizedSession,
  id: string,
  input: ConnectorSignInRequest,
  request: Request,
): Promise<ConnectorSignInResponse> {
  const connection = await requireUsable(session, id)
  const person = personOf(session)
  const { url, signIn, name } = connection.connector
  if (signIn === 'key' && !input.key) throw new BadRequestError('This connector takes an API key: send `key`.')
  if (signIn !== 'key' && input.key) throw new BadRequestError('This connector signs in through the browser and takes no key.')
  const outcome = await reaching(person, connection, async (outbound) => {
    if (input.key) {
      const access = { token: async () => input.key, refused: ANONYMOUS.refused }
      const read = await readTools(url, access, outbound).catch((error: unknown) => {
        throw refusesKey(error) ? new ConnectorSignInError(name) : error
      })
      await saveAccount(person, id, { status: 'signed_in', sealedSignIn: await sealSignIn(person, id, { key: input.key }) })
      await storeTools(person, connection, read, outbound)
      return { needs: 'none' as const, signInUrl: null }
    }
    const look = await lookWithoutSignIn(url, outbound)
    if ('read' in look) {
      await saveAccount(person, id, { status: 'signed_in', sealedSignIn: null })
      await storeTools(person, connection, look.read, outbound)
      return { needs: 'none' as const, signInUrl: null }
    }
    const state = randomBytes(32).toString('base64url')
    try {
      const started = await startSignIn(url, await appOf(connection), state, outbound.fetch, look.challenge)
      await saveAccount(person, id, {
        sealedPending: await sealSignIn(person, id, started.record),
        pendingStateHash: hashOf(state),
        pendingUntil: new Date(Date.now() + PENDING_SIGN_IN_MS),
      })
      return { needs: 'browser' as const, signInUrl: started.signInUrl }
    } catch (error) {
      if (error instanceof OtherSignInNeeded) return { needs: error.needs, signInUrl: null }
      throw error
    }
  })
  if (outcome.needs === 'none') await audit(session, 'connector.signed_in', id, { host: hostOf(url) }, request)
  return { ...outcome, connector: await viewNow(session, id) }
}

export type SignInOutcome =
  | { connectorId: string; problem: null | 'declined' | 'app-refused' | 'issuer-mismatch' | 'failed' | 'unread' }
  | { connectorId: null; problem: 'lapsed' }

const LAPSED: SignInOutcome = { connectorId: null, problem: 'lapsed' }

const WAIT_FOR_OTHER_MS = 500
const WAITS_FOR_OTHER = 40

/** Browsers ask for the address a sign-in returns to twice at times; the second is told how the first one ended. */
async function outcomeOfOther(person: Person, connectorId: string, stateHash: string): Promise<null | 'failed'> {
  for (let waits = 0; waits < WAITS_FOR_OTHER; waits += 1) {
    const [connection] = await selectConnections(person, connectorId)
    if (connection?.account?.pendingStateHash !== stateHash) return 'failed'
    if (connection.account.status === 'signed_in') return null
    await pause(WAIT_FOR_OTHER_MS)
  }
  return 'failed'
}

async function returnedWithoutCode(session: AuthorizedSession, stateHash: string, error?: string): Promise<SignInOutcome> {
  const connectorId = await findPending(personOf(session), stateHash)
  if (!connectorId) return LAPSED
  if (!error || error === OAuthErrorCode.AccessDenied) return { connectorId, problem: 'declined' }
  const { connector } = await requireConnection(session, connectorId)
  console.warn(`[connectors] ${hostOf(connector.url)} ended a sign-in: ${error}`)
  return { connectorId, problem: 'failed' }
}

export async function finishConnectorSignIn(session: AuthorizedSession, answer: ConnectorCallback, request: Request): Promise<SignInOutcome> {
  requireConnectors(session)
  const person = personOf(session)
  const stateHash = hashOf(answer.state)
  const { code, iss, error: refusal } = answer
  if (!code) return returnedWithoutCode(session, stateHash, refusal)
  const pending = await takePending(person, stateHash)
  if (!pending) return LAPSED
  const { connectorId, sealedPending } = pending
  if (!sealedPending) return { connectorId, problem: await outcomeOfOther(person, connectorId, stateHash) }
  const connection = await requireUsable(session, connectorId)
  const { url, name } = connection.connector
  try {
    await reaching(person, connection, async (outbound) => {
      const started = await openSignIn(person, connectorId, sealedPending)
      const app = await appOf(connection)
      const record = await finishSignIn(url, app, started, { code, ...(iss ? { iss } : {}) }, outbound.fetch).catch((error: unknown) => {
        throw app && refusesApp(error) ? new ConnectorAppRefusedError(name) : error
      })
      if (await saveSignIn(person, connectorId, stateHash, await sealSignIn(person, connectorId, record))) return
      await revokeSignIn(record, app, outbound.fetch)
      throw new NotFoundError('Nobody waits for this sign-in any more')
    })
  } catch (error) {
    await forgetPending(person, connectorId, stateHash)
    if (!(error instanceof ApiError)) throw error
    return { connectorId, problem: problemOf(error) }
  }
  await audit(session, 'connector.signed_in', connectorId, { host: hostOf(url) }, request)
  return { connectorId, problem: await problemOfFirstReading(session, connectorId) }
}

function problemOf(error: ApiError): 'app-refused' | 'issuer-mismatch' | 'failed' {
  if (error instanceof ConnectorAppRefusedError) return 'app-refused'
  return error instanceof ConnectorIssuerError ? 'issuer-mismatch' : 'failed'
}

async function problemOfFirstReading(session: AuthorizedSession, connectorId: string): Promise<null | 'failed' | 'unread'> {
  try {
    await readToolsAgain(personOf(session), await requireConnection(session, connectorId))
    return null
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    return error instanceof ConnectorSignInError ? 'failed' : 'unread'
  }
}

export async function signOutOfConnector(session: AuthorizedSession, id: string, request: Request): Promise<ConnectorView> {
  const connection = await requireConnection(session, id)
  await forgetSignIn(personOf(session), connection)
  await audit(session, 'connector.signed_out', id, { host: hostOf(connection.connector.url) }, request)
  return viewNow(session, id)
}
