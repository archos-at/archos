import 'server-only'

import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
  bearerAuthChallengeResponse,
  getOAuthProtectedResourceMetadataUrl,
  verifyBearerToken,
} from '@modelcontextprotocol/server'
import { type JWTVerifyGetKey, createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose'
import { ApiError, ServiceUnavailableError } from '@/lib/api/errors'
import { requireVerifiedContext, requirePinnedSession } from '@/lib/api/internal-envelope'
import { resolveMemberSession } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FEATURE_FLAGS, type KnownFeatureFlag } from '@/lib/authz/feature-flags'
import { getPlatformOrganizationId, isPlatformStaff } from '@/lib/authz/platform'
import { isUuid } from '@/lib/ids'
import { INTERNAL_TOKEN_HEADER, requireInternalToken } from '@/lib/internal-auth'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import {
  type DoorResource,
  MCP_SCOPES_SUPPORTED,
  acceptedAudiences,
  authkitDomain,
  authkitIssuer,
  doorOf,
  doorResourceUrl,
  requestHost,
} from './mcp-config'
import { SENSITIVITIES, type Sensitivity } from './operation'
import { earnedGrant } from './sensitive-grant'
import type { AgentDoor } from './exposure'
import { type ProposalBudget, runIdOf, runProposalsLeftOf } from './proposal-budget'
import { PRODUCT_NAME } from '@/lib/brand'
import { AGENT_KIND, type AgentKind } from '@/lib/agent-kind'
import { decisionFromRequest } from '@/lib/conversation-context'
import {
  type ConversationDecision,
  TURN_DECISION_HEADER,
  TURN_DECISION_SIGNATURE_HEADER,
} from '@/lib/conversation-context/wire'
import { REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'

export type AgentActor = 'external_agent' | AgentKind

export type AgentCredential = 'person' | 'turn' | 'job'

export interface SignedHeader {
  header: string
  signature: string
}

export interface SignedTurn {
  envelope: SignedHeader
  decision: SignedHeader | null
}

export interface AgentPrincipal {
  actor: AgentActor
  credential: AgentCredential
  session: AuthorizedSession
  clientId: string | null
  scopes: string[]
  conversationId?: string | null
  projectId?: string | null
  answerMessageId?: string | null
  decision?: ConversationDecision | null
  signedTurn?: SignedTurn | null
  /** The shelves a call was signed for that the person’s own client made from outside, in no conversation. */
  shelvesFromOutside?: readonly string[]
  sensitiveGrant?: readonly Sensitivity[]
  door?: AgentDoor
  runProposals?: ProposalBudget
}

export const SENSITIVE_OPT_IN_FLAGS: Readonly<Record<Sensitivity, KnownFeatureFlag>> = {
  access: FEATURE_FLAGS.agentMcpAccess,
  secret: FEATURE_FLAGS.agentMcpSecrets,
  control: FEATURE_FLAGS.agentMcpControls,
}

async function sensitiveOptInsOf(organizationId: string): Promise<Sensitivity[]> {
  const on = await Promise.all(
    SENSITIVITIES.map((sensitivity) => isOrgFeatureEnabled(SENSITIVE_OPT_IN_FLAGS[sensitivity], organizationId)),
  )
  return SENSITIVITIES.filter((_, index) => on[index] === true)
}

export const ANSWER_MESSAGE_HEADER = 'x-answer-message-id'

function runProposalsOf(request: Request, session: AuthorizedSession): { runProposals?: ProposalBudget } {
  const left = runProposalsLeftOf(request)
  if (left === undefined) return {}
  const runId = runIdOf(request)
  return { runProposals: { left, ...(runId ? { run: `${session.organizationId}:${session.userId}:${runId}` } : {}) } }
}

export interface AuthChallenge {
  kind: 'challenge'
  response: Response
}

export function isChallenge(value: AgentPrincipal | AuthChallenge): value is AuthChallenge {
  return 'kind' in value && value.kind === 'challenge'
}

export interface PrincipalDeps {
  jwks?: JWTVerifyGetKey
  sensitiveScopeEnforced?: boolean
}

const challenge = (response: Response): AuthChallenge => ({ kind: 'challenge', response })

const refuse = (status: number, message: string): AuthChallenge =>
  challenge(Response.json({ error: message, code: status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE' }, { status }))

const remoteKeys = new Map<string, JWTVerifyGetKey>()

export function authkitKeys(domain: string, deps: PrincipalDeps = {}): JWTVerifyGetKey {
  if (deps.jwks) return deps.jwks
  let keys = remoteKeys.get(domain)
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`https://${domain}/oauth2/jwks`))
    remoteKeys.set(domain, keys)
  }
  return keys
}

function stringClaim(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function acceptedAudienceOf(aud: unknown, accepted: readonly string[]): URL | null {
  const named = (Array.isArray(aud) ? aud : [aud]).filter((value): value is string => typeof value === 'string')
  const match = named.find((value) => accepted.includes(value))
  return match ? new URL(match) : null
}

export function keysUnavailable(error: unknown): boolean {
  if (error instanceof OAuthError) return false
  if (!(error instanceof joseErrors.JOSEError)) return true
  return error instanceof joseErrors.JWKSTimeout || error instanceof joseErrors.JWKSInvalid || error.code === joseErrors.JOSEError.code
}

export function tokenVerifier(
  domain: string,
  issuer: string,
  deps: PrincipalDeps,
  door: DoorResource = 'mcp',
): OAuthTokenVerifier {
  const audiences = acceptedAudiences(door)
  return {
    async verifyAccessToken(token): Promise<AuthInfo> {
      try {
        const { payload } = await jwtVerify(token, authkitKeys(domain, deps), {
          issuer,
          audience: audiences,
          algorithms: ['RS256'],
        })
        const scope = stringClaim(payload.scope)
        const resource = acceptedAudienceOf(payload.aud, audiences)
        if (!resource) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Token was not issued for this resource')
        return {
          token,
          clientId: stringClaim(payload.client_id) ?? '',
          scopes: scope ? scope.split(/\s+/) : [],
          expiresAt: payload.exp,
          resource,
          extra: { sub: payload.sub ?? null, orgId: stringClaim(payload.org_id) },
        }
      } catch (error) {
        if (keysUnavailable(error)) throw new ServiceUnavailableError('The sign-in keys could not be fetched, so the token was not checked. Try again shortly.')
        const reason = error instanceof joseErrors.JOSEError ? error.message : 'token could not be verified'
        throw new OAuthError(OAuthErrorCode.InvalidToken, reason)
      }
    },
  }
}

async function externalPrincipal(request: Request, deps: PrincipalDeps): Promise<AgentPrincipal | AuthChallenge> {
  const door = doorOf(request)
  const domain = authkitDomain()
  const issuer = authkitIssuer()
  const resource = doorResourceUrl(door, process.env, requestHost(request))
  if (!domain || !issuer || !resource) {
    return refuse(
      503,
      'The agent door is not configured on this deployment (WORKOS_AUTHKIT_DOMAIN / MCP_RESOURCE_URL).',
    )
  }
  const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resource)

  let auth: AuthInfo
  try {
    auth = await verifyBearerToken(request.headers.get('authorization'), {
      verifier: tokenVerifier(domain, issuer, deps, door),
      resourceMetadataUrl,
    })
  } catch (error) {
    if (error instanceof ServiceUnavailableError) throw error
    return challenge(bearerAuthChallengeResponse(error, { requiredScopes: [...MCP_SCOPES_SUPPORTED], resourceMetadataUrl }))
  }

  const userId = stringClaim(auth.extra?.sub)
  const organizationId = stringClaim(auth.extra?.orgId)
  if (!userId) return refuse(403, 'The token names no user.')
  if (!organizationId) {
    return refuse(
      403,
      'The token is not bound to an organization. Sign in to ' + PRODUCT_NAME + ' with an organization and authorize the client again.',
    )
  }

  if (door === 'platform') return platformPrincipal(auth, userId, deps)

  if (!(await isOrgFeatureEnabled(FEATURE_FLAGS.agentMcp, organizationId))) {
    return refuse(403, 'Agent access (MCP) is not enabled for this organization.')
  }

  const session = await freshSession(userId, organizationId)
  if (!session) return refuse(403, 'You are not a member of this organization.')

  return {
    actor: 'external_agent',
    credential: 'person',
    session,
    clientId: auth.clientId || null,
    scopes: auth.scopes,
    sensitiveGrant: earnedGrant(await sensitiveOptInsOf(organizationId), auth.scopes, deps.sensitiveScopeEnforced),
  }
}

function freshSession(userId: string, organizationId: string): Promise<AuthorizedSession | null> {
  return resolveMemberSession({ userId, email: null, organizationId })
}

async function platformPrincipal(auth: AuthInfo, userId: string, deps: PrincipalDeps): Promise<AgentPrincipal | AuthChallenge> {
  const platformOrganizationId = await getPlatformOrganizationId()
  if (!platformOrganizationId) return refuse(503, 'The platform organization could not be resolved. Try again shortly.')
  if (!(await isOrgFeatureEnabled(FEATURE_FLAGS.platformAgentMcp, platformOrganizationId))) {
    return refuse(403, 'Agent access to the platform console (MCP) is not enabled.')
  }
  const session = await freshSession(userId, platformOrganizationId)
  if (!session) return refuse(403, 'You are not a member of the GRID Platform organization.')
  if (!(await isPlatformStaff(session))) return refuse(403, 'You hold no platform permission.')

  return {
    actor: 'external_agent',
    credential: 'person',
    session,
    clientId: auth.clientId || null,
    scopes: auth.scopes,
    sensitiveGrant: earnedGrant(await sensitiveOptInsOf(platformOrganizationId), auth.scopes, deps.sensitiveScopeEnforced),
    door: 'platform',
  }
}

function answerMessageIdOf(request: Request): string | null {
  const value = request.headers.get(ANSWER_MESSAGE_HEADER)?.trim()
  return value && isUuid(value) ? value : null
}

function signedPair(request: Request, header: string, signature: string): SignedHeader | null {
  const value = request.headers.get(header)
  const signed = request.headers.get(signature)
  return value && signed ? { header: value, signature: signed } : null
}

function signedTurnOf(request: Request, decision: ConversationDecision | null): SignedTurn | null {
  const envelope = signedPair(request, REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT, REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG)
  if (!envelope) return null
  return { envelope, decision: decision ? signedPair(request, TURN_DECISION_HEADER, TURN_DECISION_SIGNATURE_HEADER) : null }
}

async function agentPrincipal(request: Request): Promise<AgentPrincipal | AuthChallenge> {
  const denied = requireInternalToken(request, 'mcp')
  if (denied) return challenge(denied)
  try {
    const context = requireVerifiedContext(request)
    const decision = decisionFromRequest(request)
    const session = await requirePinnedSession(context)
    return {
      actor: AGENT_KIND,
      credential: 'turn',
      session,
      clientId: null,
      scopes: [],
      conversationId: context.conversationId,
      projectId: context.projectId,
      answerMessageId: answerMessageIdOf(request),
      ...runProposalsOf(request, session),
      decision,
      signedTurn: signedTurnOf(request, decision),
      ...(context.contextKind === 'external' && !context.conversationId ? { shelvesFromOutside: context.collectionScope } : {}),
    }
  } catch (error) {
    if (error instanceof ApiError) {
      return challenge(Response.json({ error: error.message, code: error.code }, { status: error.status }))
    }
    throw error
  }
}

export async function resolvePrincipal(
  request: Request,
  deps: PrincipalDeps = {},
): Promise<AgentPrincipal | AuthChallenge> {
  if (request.headers.has(INTERNAL_TOKEN_HEADER)) {
    if (doorOf(request) === 'platform') return refuse(403, PRODUCT_NAME + ' does not use the platform door.')
    return agentPrincipal(request)
  }
  return externalPrincipal(request, deps)
}
