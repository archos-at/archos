/**
 * @vitest-environment node
 */

import { closedContext } from '@/lib/conversation-context/context.fixtures'
import { decisionOf, signDecision } from '@/lib/conversation-context/wire'
import { SignJWT, createLocalJWKSet, errors as joseErrors, exportJWK, generateKeyPair } from 'jose'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/pinned-session', () => ({ resolveMemberSession: vi.fn(), resolvePinnedRequesterSessionStrict: vi.fn() }))
vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: vi.fn() }))

import { resolveMemberSession, resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { MEMBERSHIP_TTL_MS } from '@/lib/authz/project-membership'
import { buildRequestContextEnvelope, REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { protectedResourceMetadata } from './mcp-config'
import {
  ANSWER_MESSAGE_HEADER,
  type AgentPrincipal,
  type AuthChallenge,
  isChallenge,
  resolvePrincipal,
  tokenVerifier,
} from './principal'

const DOMAIN = 'auth.example.test'
const ISSUER = `https://${DOMAIN}`
const RESOURCE = 'https://app.example.test/api/mcp'
const A2A_RESOURCE = 'https://app.example.test/api/a2a'
const SECRET = 'internal-token-for-tests' // pragma: allowlist secret
const KID = 'test-key'

const session: AuthorizedSession = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin',
  permissions: [],
  featureFlags: null,
}

let privateKey: CryptoKey
let jwks: ReturnType<typeof createLocalJWKSet>

beforeAll(async () => {
  const pair = await generateKeyPair('RS256')
  privateKey = pair.privateKey as CryptoKey
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'RS256', use: 'sig' }] })
})

async function token(claims: Record<string, unknown> = {}, options: { aud?: string; exp?: number | string; iss?: string } = {}) {
  const jwt = new SignJWT({ client_id: 'client_claude', scope: 'openid profile', org_id: 'org_1', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: KID })
    .setSubject('user_1')
    .setIssuer(options.iss ?? ISSUER)
    .setAudience(options.aud ?? RESOURCE)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
    .setExpirationTime(options.exp ?? '10m')
  return jwt.sign(privateKey)
}

const bearerAt = (url: string, jwt: string) =>
  new Request(url, { method: 'POST', headers: { authorization: `Bearer ${jwt}` } })
const bearer = (jwt: string) => bearerAt(RESOURCE, jwt)

function challengeOf(result: AgentPrincipal | AuthChallenge): AuthChallenge {
  if (!isChallenge(result)) throw new Error('expected a challenge')
  return result
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', DOMAIN)
  vi.stubEnv('MCP_RESOURCE_URL', RESOURCE)
  vi.stubEnv('MCP_FORMER_ORIGINS', undefined)
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(resolveMemberSession).mockResolvedValue(session)
  vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(session)
  vi.mocked(isOrgFeatureEnabled).mockResolvedValue(true)
})

describe('external agent (bearer token)', () => {
  it('resolves a valid AuthKit token to the person, from live membership', async () => {
    const result = await resolvePrincipal(bearer(await token()), { jwks })

    expect(result).toEqual({
      actor: 'external_agent',
      credential: 'person',
      session,
      clientId: 'client_claude',
      scopes: ['openid', 'profile'],
      sensitiveGrant: [],
    })
    expect(resolveMemberSession).toHaveBeenCalledWith({ userId: 'user_1', email: null, organizationId: 'org_1' })
    expect(MEMBERSHIP_TTL_MS).toBeLessThanOrEqual(60_000)
    expect(isOrgFeatureEnabled).toHaveBeenCalledWith('agent-mcp', 'org_1')
  })

  it('earns the classes the organization opted into, each on its own, once the sensitive scope is enforced', async () => {
    vi.mocked(isOrgFeatureEnabled).mockImplementation(async (flag) => flag !== 'agent-mcp-secrets')
    const scoped = await token({ scope: 'openid documents:sensitive' })
    const enforced = (await resolvePrincipal(bearer(scoped), { jwks, sensitiveScopeEnforced: true })) as AgentPrincipal
    expect(enforced.sensitiveGrant).toEqual(['access', 'control'])
    const unenforced = (await resolvePrincipal(bearer(scoped), { jwks })) as AgentPrincipal
    expect(unenforced.sensitiveGrant).toEqual([])
    expect(isOrgFeatureEnabled).toHaveBeenCalledWith('agent-mcp-access', 'org_1')
    expect(isOrgFeatureEnabled).toHaveBeenCalledWith('agent-mcp-secrets', 'org_1')
    expect(isOrgFeatureEnabled).toHaveBeenCalledWith('agent-mcp-controls', 'org_1')
  })

  it('never carries the token into the session', async () => {
    const result = await resolvePrincipal(bearer(await token()), { jwks })
    expect(isChallenge(result) ? null : result.session.accessToken).toBe('')
  })

  it('refuses a request with no bearer token and tells the client where to start OAuth', async () => {
    const { response } = challengeOf(await resolvePrincipal(new Request(RESOURCE, { method: 'POST' }), { jwks }))
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toMatch(/^Bearer /)
    expect(response.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://app.example.test/.well-known/oauth-protected-resource/api/mcp"',
    )
  })

  it('names in the challenge the scopes its metadata lists, on every door, so a client asks for the same ones either way', async () => {
    const PLATFORM_RESOURCE = 'https://app.example.test/api/platform/mcp'
    for (const [url, door] of [[RESOURCE, 'mcp'], [A2A_RESOURCE, 'a2a'], [PLATFORM_RESOURCE, 'platform']] as const) {
      const listed = protectedResourceMetadata(process.env, door)?.scopes_supported?.join(' ')
      expect(listed, door).toBeTruthy()
      for (const request of [new Request(url, { method: 'POST' }), bearerAt(url, 'not-a-token')]) {
        const { response } = challengeOf(await resolvePrincipal(request, { jwks }))
        expect(response.status, door).toBe(401)
        expect(response.headers.get('www-authenticate'), door).toContain(`scope="${listed}"`)
      }
    }
  })

  it('names those scopes without demanding them: a token that carries none of them still opens the door', async () => {
    const result = await resolvePrincipal(bearer(await token({ scope: undefined })), { jwks })
    expect(isChallenge(result) ? null : result.scopes).toEqual([])
  })

  it('refuses a token minted for another audience', async () => {
    const { response } = challengeOf(
      await resolvePrincipal(bearer(await token({}, { aud: 'https://other.example/api/mcp' })), { jwks }),
    )
    expect(response.status).toBe(401)
    expect(resolveMemberSession).not.toHaveBeenCalled()
  })

  it('takes a token for the A2A door on either door: both are this server’s resources (ADR-0124)', async () => {
    const forA2a = await token({}, { aud: A2A_RESOURCE })
    expect(isChallenge(await resolvePrincipal(bearer(forA2a), { jwks }))).toBe(false)
    expect(isChallenge(await resolvePrincipal(bearerAt(A2A_RESOURCE, forA2a), { jwks }))).toBe(false)
    expect(isChallenge(await resolvePrincipal(bearerAt(A2A_RESOURCE, await token()), { jwks }))).toBe(false)
  })

  it('takes either door’s audience spelled with a trailing slash', async () => {
    for (const aud of [`${A2A_RESOURCE}/`, `${RESOURCE}/`]) {
      const jwt = await token({}, { aud })
      expect(isChallenge(await resolvePrincipal(bearer(jwt), { jwks })), aud).toBe(false)
      expect(isChallenge(await resolvePrincipal(bearerAt(A2A_RESOURCE, jwt), { jwks })), aud).toBe(false)
    }
  })

  it('names the audience the token carries as its resource, not the door it was sent to', async () => {
    const verifier = tokenVerifier(DOMAIN, ISSUER, { jwks })
    expect((await verifier.verifyAccessToken(await token({}, { aud: A2A_RESOURCE }))).resource?.href).toBe(A2A_RESOURCE)
    expect((await verifier.verifyAccessToken(await token())).resource?.href).toBe(RESOURCE)
  })

  it('keeps the platform door’s audience apart from the office doors’, both ways (ADR-0126)', async () => {
    const PLATFORM_RESOURCE = 'https://app.example.test/api/platform/mcp'
    const office = tokenVerifier(DOMAIN, ISSUER, { jwks }, 'mcp')
    const platform = tokenVerifier(DOMAIN, ISSUER, { jwks }, 'platform')
    await expect(office.verifyAccessToken(await token({}, { aud: PLATFORM_RESOURCE }))).rejects.toThrow()
    await expect(tokenVerifier(DOMAIN, ISSUER, { jwks }, 'a2a').verifyAccessToken(await token({}, { aud: PLATFORM_RESOURCE }))).rejects.toThrow()
    for (const aud of [RESOURCE, A2A_RESOURCE]) {
      await expect(platform.verifyAccessToken(await token({}, { aud })), aud).rejects.toThrow()
    }
    expect((await platform.verifyAccessToken(await token({}, { aud: PLATFORM_RESOURCE }))).resource?.href).toBe(PLATFORM_RESOURCE)
  })

  it('refuses a foreign audience on the A2A door too, and points it at the A2A door’s metadata', async () => {
    for (const aud of ['https://other.example/api/a2a', 'https://other.example/api/mcp', 'https://app.example.test/api/other']) {
      const { response } = challengeOf(await resolvePrincipal(bearerAt(A2A_RESOURCE, await token({}, { aud })), { jwks }))
      expect(response.status, aud).toBe(401)
      expect(response.headers.get('www-authenticate')).toContain(
        'resource_metadata="https://app.example.test/.well-known/oauth-protected-resource/api/a2a"',
      )
    }
    expect(resolveMemberSession).not.toHaveBeenCalled()
  })

  describe('after a domain move (MCP_FORMER_ORIGINS)', () => {
    const FORMER = 'https://app.old.test'
    const onFormerHost = (path: string, jwt?: string) =>
      new Request(`http://10.0.0.7:3000${path}`, {
        method: 'POST',
        headers: { host: 'app.old.test', ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) },
      })

    beforeEach(() => {
      vi.stubEnv('MCP_FORMER_ORIGINS', FORMER)
    })

    it('takes a token an old connector holds for the former host, on either host', async () => {
      const old = await token({}, { aud: `${FORMER}/api/mcp` })
      expect(isChallenge(await resolvePrincipal(onFormerHost('/api/mcp', old), { jwks }))).toBe(false)
      expect(isChallenge(await resolvePrincipal(bearer(old), { jwks }))).toBe(false)
      expect(isChallenge(await resolvePrincipal(onFormerHost('/api/a2a', await token({}, { aud: `${FORMER}/api/a2a` })), { jwks }))).toBe(false)
    })

    it('takes a token for the current host on the former one', async () => {
      expect(isChallenge(await resolvePrincipal(onFormerHost('/api/mcp', await token()), { jwks }))).toBe(false)
    })

    it('points a client on the former host at that host’s metadata, so its resource matches the URL it holds', async () => {
      const { response } = challengeOf(await resolvePrincipal(onFormerHost('/api/mcp'), { jwks }))
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toContain(
        `resource_metadata="${FORMER}/.well-known/oauth-protected-resource/api/mcp"`,
      )
    })

    it('still keeps the platform door apart: a former office token is refused there, a former platform token accepted', async () => {
      const platform = tokenVerifier(DOMAIN, ISSUER, { jwks }, 'platform')
      await expect(platform.verifyAccessToken(await token({}, { aud: `${FORMER}/api/mcp` }))).rejects.toThrow()
      const accepted = await platform.verifyAccessToken(await token({}, { aud: `${FORMER}/api/platform/mcp` }))
      expect(accepted.resource?.href).toBe(`${FORMER}/api/platform/mcp`)
    })

    it('ignores an entry that is not an origin, and a host it was not told about', async () => {
      vi.stubEnv('MCP_FORMER_ORIGINS', `not a url, ftp://x.test, ${FORMER}/ignored-path`)
      expect(isChallenge(await resolvePrincipal(onFormerHost('/api/mcp', await token({}, { aud: `${FORMER}/api/mcp` })), { jwks }))).toBe(false)
      const stray = await token({}, { aud: 'https://app.elsewhere.test/api/mcp' })
      expect(isChallenge(await resolvePrincipal(bearer(stray), { jwks }))).toBe(true)
    })
  })

  it('refuses an expired token', async () => {
    const expired = await token({}, { exp: Math.floor(Date.now() / 1000) - 60 })
    const { response } = challengeOf(await resolvePrincipal(bearer(expired), { jwks }))
    expect(response.status).toBe(401)
  })

  it('refuses a token from another issuer', async () => {
    const { response } = challengeOf(
      await resolvePrincipal(bearer(await token({}, { iss: 'https://evil.example' })), { jwks }),
    )
    expect(response.status).toBe(401)
  })

  it('refuses a token signed by an unknown key', async () => {
    const other = await generateKeyPair('RS256')
    const forged = await new SignJWT({ org_id: 'org_1' })
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setSubject('user_1')
      .setIssuer(ISSUER)
      .setAudience(RESOURCE)
      .setExpirationTime('10m')
      .sign(other.privateKey)
    const { response } = challengeOf(await resolvePrincipal(bearer(forged), { jwks }))
    expect(response.status).toBe(401)
  })

  it.each([
    ['no answer in time', new joseErrors.JWKSTimeout()],
    ['a bad answer', new joseErrors.JOSEError('Expected 200 OK from the JSON Web Key Set HTTP response')],
    ['no connection', new TypeError('fetch failed')],
  ])('says try again, not that the token is bad, when the signing keys cannot be fetched: %s', async (_label, failure) => {
    const keysDown = async () => Promise.reject(failure)
    await expect(resolvePrincipal(bearer(await token()), { jwks: keysDown })).rejects.toMatchObject({ status: 503 })
  })

  it('answers 403 with a clear message when the token has no organization', async () => {
    const { response } = challengeOf(await resolvePrincipal(bearer(await token({ org_id: undefined })), { jwks }))
    expect(response.status).toBe(403)
    expect(((await response.json()) as { error: string }).error).toMatch(/not bound to an organization/)
  })

  it('answers 403 when the organization has not enabled agent access', async () => {
    vi.mocked(isOrgFeatureEnabled).mockResolvedValue(false)
    const { response } = challengeOf(await resolvePrincipal(bearer(await token()), { jwks }))
    expect(response.status).toBe(403)
    expect(resolveMemberSession).not.toHaveBeenCalled()
  })

  it('answers 403 when the person is no longer a member', async () => {
    vi.mocked(resolveMemberSession).mockResolvedValue(null)
    const { response } = challengeOf(await resolvePrincipal(bearer(await token()), { jwks }))
    expect(response.status).toBe(403)
  })

  it('answers 503 while the deployment has no AuthKit domain', async () => {
    vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', undefined)
    const { response } = challengeOf(await resolvePrincipal(bearer(await token()), { jwks }))
    expect(response.status).toBe(503)
  })
})

describe('The in-product agent (internal token and envelope)', () => {
  function envelope(overrides: { issuedAt?: number } = {}) {
    const { header, signature } = buildRequestContextEnvelope(
      {
        organizationId: 'org_1',
        userId: 'user_1',
        projectId: 'proj_1',
        conversationId: 'conv_1',
        issuedAt: overrides.issuedAt ?? Date.now(),
      },
      SECRET,
    )
    return {
      [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
      [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
    }
  }

  const inProduct = (headers: Record<string, string>) =>
    new Request(RESOURCE, { method: 'POST', headers: { 'x-internal-token': SECRET, ...headers } })

  it('resolves a verified envelope to the in-product agent, with its conversation and project', async () => {
    const headers = envelope()
    const result = await resolvePrincipal(inProduct(headers), { jwks })
    expect(result).toEqual({
      actor: 'agent',
      credential: 'turn',
      session,
      clientId: null,
      scopes: [],
      conversationId: 'conv_1',
      projectId: 'proj_1',
      answerMessageId: null,
      decision: null,
      signedTurn: {
        envelope: {
          header: headers[REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT],
          signature: headers[REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG],
        },
        decision: null,
      },
    })
    expect(isOrgFeatureEnabled).not.toHaveBeenCalled()
  })

  it('reads the answer id the turn names, and ignores one that is not a uuid', async () => {
    const answer = '0b8f3c2e-5d1a-4c6b-9e7f-1a2b3c4d5e6f'
    const named = await resolvePrincipal(inProduct({ ...envelope(), [ANSWER_MESSAGE_HEADER]: answer }), { jwks })
    expect(named).toMatchObject({ actor: 'agent', answerMessageId: answer })
    const junk = await resolvePrincipal(inProduct({ ...envelope(), [ANSWER_MESSAGE_HEADER]: 'drop table' }), { jwks })
    expect(junk).toMatchObject({ actor: 'agent', answerMessageId: null })
  })

  it('carries the turn decision the agent sends, and refuses one the BFF did not sign (ADR-0194)', async () => {
    const decided = signDecision(decisionOf(closedContext('chat', 'conv_1'), { organizationId: 'org_1', userId: 'user_1' }, null, Date.now()), SECRET)
    const carried = await resolvePrincipal(
      inProduct({ ...envelope(), 'x-turn-decision': decided.header, 'x-turn-decision-signature': decided.signature }),
      { jwks },
    )
    expect(carried).toMatchObject({
      actor: 'agent',
      decision: { conversationId: 'conv_1', kind: 'chat' },
      signedTurn: { decision: { header: decided.header, signature: decided.signature } },
    })

    const forged = signDecision(decisionOf(closedContext('chat', 'conv_1'), { organizationId: 'org_1', userId: 'user_1' }, null, Date.now()), 'forged')
    const { response } = challengeOf(
      await resolvePrincipal(
        inProduct({ ...envelope(), 'x-turn-decision': forged.header, 'x-turn-decision-signature': forged.signature }),
        { jwks },
      ),
    )
    expect(response.status).toBe(401)
  })

  it('refuses the service token alone', async () => {
    const { response } = challengeOf(await resolvePrincipal(inProduct({}), { jwks }))
    expect(response.status).toBe(401)
  })

  it('refuses a wrong service token', async () => {
    const request = new Request(RESOURCE, {
      method: 'POST',
      headers: { 'x-internal-token': 'nope', ...envelope() },
    })
    const { response } = challengeOf(await resolvePrincipal(request, { jwks }))
    expect(response.status).toBe(403)
  })

  it('refuses an envelope outside its window', async () => {
    const stale = envelope({ issuedAt: Date.now() - 7 * 60 * 60 * 1000 })
    const { response } = challengeOf(await resolvePrincipal(inProduct(stale), { jwks }))
    expect(response.status).toBe(401)
  })

  it('resolves nobody while the membership cannot be read', async () => {
    vi.mocked(resolvePinnedRequesterSessionStrict).mockRejectedValue(new Error('WorkOS 503'))
    await expect(resolvePrincipal(inProduct(envelope()), { jwks })).rejects.toThrow('WorkOS 503')
  })

  it('refuses an envelope whose person has left', async () => {
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(null)
    const { response } = challengeOf(await resolvePrincipal(inProduct(envelope()), { jwks }))
    expect(response.status).toBe(403)
  })
})
