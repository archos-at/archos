import 'server-only'
import {
  OAuthError,
  OAuthErrorCode,
  RegistrationRejectedError,
  auth,
  discoverOAuthServerInfo,
  refreshAuthorization,
  type FetchLike,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client'
import { appOriginOf } from '@/lib/app-origin'
import { PRODUCT_NAME } from '@/lib/brand'
import { assertSafeBaseUrl } from '@/lib/llm-credentials/base-url'

/** What one person's sign-in to one server is made of. Sealed as a whole, never logged, never sent to a browser. */
export interface SignInRecord {
  key?: string
  client?: StoredOAuthClientInformation
  tokens?: StoredOAuthTokens
  expiresAt?: number
  discovery?: OAuthDiscoveryState
  resource?: string
  verifier?: string
}

export interface RegisteredApp {
  clientId: string
  clientSecret: string | null
}

export interface Challenge {
  resourceMetadataUrl?: URL
  scope?: string
}

function withTokens(record: SignInRecord, tokens: StoredOAuthTokens): SignInRecord {
  const { expiresAt: _, ...rest } = record
  return { ...rest, tokens, ...(tokens.expires_in ? { expiresAt: Date.now() + tokens.expires_in * 1000 } : {}) }
}

export class OtherSignInNeeded extends Error {
  constructor(readonly needs: 'registered-app' | 'key') {
    super(`The service needs another sign-in: ${needs}`)
  }
}

export class SignInLapsed extends Error {}

export const CALLBACK_PATH = '/api/connectors/callback'
export const CLIENT_METADATA_PATH = '/api/connectors/client-metadata'

const SILENT = {}

function requiredOrigin(): string {
  const origin = appOriginOf()
  if (!origin) throw new Error('The app origin is not configured')
  return origin
}

export function clientMetadataOf(origin: string): OAuthClientMetadata {
  return {
    client_name: PRODUCT_NAME,
    client_uri: origin,
    redirect_uris: [`${origin}${CALLBACK_PATH}`],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }
}

export function clientMetadataDocument(): OAuthClientMetadata & { client_id: string } {
  const origin = requiredOrigin()
  return { client_id: `${origin}${CLIENT_METADATA_PATH}`, ...clientMetadataOf(origin) }
}

const APP_AUTH_METHODS = ['none', 'client_secret_post', 'client_secret_basic'] as const

function appAuthMethodFor(discovery: OAuthDiscoveryState | undefined): string {
  const supported = discovery?.authorizationServerMetadata?.token_endpoint_auth_methods_supported
  return APP_AUTH_METHODS.find((method) => supported?.includes(method)) ?? 'none'
}

interface BrowserSignIn {
  readonly provider: OAuthClientProvider
  readonly signInUrl: () => URL | undefined
}

function browserSignIn(record: SignInRecord, app: RegisteredApp | null, state: string | null): BrowserSignIn {
  const origin = requiredOrigin()
  let signInUrl: URL | undefined
  const registered = app
    ? { client_id: app.clientId, ...(app.clientSecret ? { client_secret: app.clientSecret } : {}) }
    : undefined
  return {
    signInUrl: () => signInUrl,
    provider: {
      redirectUrl: `${origin}${CALLBACK_PATH}`,
      clientMetadata: { ...clientMetadataOf(origin), token_endpoint_auth_method: appAuthMethodFor(record.discovery) },
      ...(origin.startsWith('https:') ? { clientMetadataUrl: `${origin}${CLIENT_METADATA_PATH}` } : {}),
      sdkLogger: SILENT,
      state: () => {
        if (!state) throw new SignInLapsed()
        return state
      },
      clientInformation: () => registered ?? record.client,
      saveClientInformation: (client) => {
        if (!registered) record.client = client
      },
      tokens: () => undefined,
      saveTokens: (tokens) => {
        Object.assign(record, withTokens(record, tokens))
      },
      saveCodeVerifier: (verifier) => {
        record.verifier = verifier
      },
      codeVerifier: () => {
        if (!record.verifier) throw new SignInLapsed()
        return record.verifier
      },
      saveDiscoveryState: (discovery) => {
        record.discovery = discovery
      },
      discoveryState: () => record.discovery,
      saveResourceUrl: (resource) => {
        record.resource = String(resource)
      },
      redirectToAuthorization: (url) => {
        signInUrl = url
      },
    },
  }
}

const isPassing = (status: number): boolean => status >= 500 || status === 408 || status === 429

function registersNoApps(error: unknown): boolean {
  if (error instanceof RegistrationRejectedError) return !isPassing(error.status)
  return error instanceof Error && /dynamic client registration/i.test(error.message)
}

const namesSignInServer = ({ discovery }: SignInRecord): boolean =>
  Boolean(discovery?.authorizationServerMetadata || discovery?.resourceMetadata?.authorization_servers?.length)

export async function startSignIn(
  serverUrl: string,
  app: RegisteredApp | null,
  state: string,
  fetchFn: FetchLike,
  challenge: Challenge = {},
): Promise<{ record: SignInRecord; signInUrl: string }> {
  const { resourceMetadataUrl } = challenge
  const found = await discoverOAuthServerInfo(serverUrl, { resourceMetadataUrl, fetchFn })
  const record: SignInRecord = { discovery: { ...found, resourceMetadataUrl: resourceMetadataUrl?.toString() } }
  const signIn = browserSignIn(record, app, state)
  try {
    await auth(signIn.provider, { serverUrl, fetchFn, ...challenge })
  } catch (error) {
    if (!app && registersNoApps(error)) throw new OtherSignInNeeded(namesSignInServer(record) ? 'registered-app' : 'key')
    throw error
  }
  const signInUrl = signIn.signInUrl()?.toString()
  if (!signInUrl) throw new Error('The server gave no sign-in address')
  assertSafeBaseUrl(signInUrl)
  return { record, signInUrl }
}

export async function finishSignIn(
  serverUrl: string,
  app: RegisteredApp | null,
  started: SignInRecord,
  answer: { code: string; iss?: string },
  fetchFn: FetchLike,
): Promise<SignInRecord> {
  const record = { ...started }
  await auth(browserSignIn(record, app, null).provider, {
    serverUrl,
    fetchFn,
    authorizationCode: answer.code,
    ...(answer.iss ? { iss: answer.iss } : {}),
  })
  if (!record.tokens) throw new SignInLapsed()
  delete record.verifier
  return record
}

export const refusesApp = (error: unknown): boolean =>
  error instanceof OAuthError && (error.code === OAuthErrorCode.InvalidClient || error.code === OAuthErrorCode.UnauthorizedClient)

const ERRORS_THAT_PASS: ReadonlySet<unknown> = new Set(['server_error', 'temporarily_unavailable', 'slow_down', 'too_many_requests'])

async function refusesForGood(answer: Response): Promise<boolean> {
  if (isPassing(answer.status)) return false
  const said: unknown = await answer.clone().json().catch(() => null)
  return !(typeof said === 'object' && said !== null && 'error' in said && ERRORS_THAT_PASS.has(said.error))
}

function clientOf(record: SignInRecord, app: RegisteredApp | null): StoredOAuthClientInformation | null {
  if (app) return { client_id: app.clientId, ...(app.clientSecret ? { client_secret: app.clientSecret } : {}) }
  return record.client ?? null
}

/** A new access token for the same sign-in. `SignInLapsed` once the service no longer accepts it; anything else may pass by itself. */
export async function renewSignIn(record: SignInRecord, app: RegisteredApp | null, fetchFn: FetchLike): Promise<SignInRecord> {
  const refreshToken = record.tokens?.refresh_token
  const clientInformation = clientOf(record, app)
  if (!refreshToken || !record.discovery || !clientInformation) throw new SignInLapsed()
  let forGood = false
  try {
    const tokens = await refreshAuthorization(record.discovery.authorizationServerUrl, {
      metadata: record.discovery.authorizationServerMetadata,
      clientInformation,
      refreshToken,
      resource: record.resource,
      fetchFn: async (url, init) => {
        const answer = await fetchFn(url, init)
        forGood = await refusesForGood(answer)
        return answer
      },
    })
    return withTokens(record, { ...tokens, issuer: record.tokens?.issuer })
  } catch (error) {
    if (error instanceof OAuthError && forGood) throw new SignInLapsed()
    throw error
  }
}

const REVOKE_TIMEOUT_MS = 5_000

function revocationEndpointOf(record: SignInRecord): string | null {
  const endpoint = (record.discovery?.authorizationServerMetadata as { revocation_endpoint?: unknown } | undefined)?.revocation_endpoint
  return typeof endpoint === 'string' ? endpoint : null
}

/** Tells the service to forget the sign-in (RFC 7009). Best effort: whether or not it answers, the stored sign-in is deleted. */
export async function revokeSignIn(record: SignInRecord, app: RegisteredApp | null, fetchFn: FetchLike): Promise<void> {
  const endpoint = revocationEndpointOf(record)
  const token = record.tokens?.refresh_token ?? record.tokens?.access_token
  const client = clientOf(record, app)
  if (!endpoint || !token || !client) return
  const body = new URLSearchParams({ token, client_id: client.client_id })
  if (client.client_secret) body.set('client_secret', client.client_secret)
  await fetchFn(endpoint, { method: 'POST', body, signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS) }).then(
    (response) => response.body?.cancel(),
    () => undefined,
  )
}
