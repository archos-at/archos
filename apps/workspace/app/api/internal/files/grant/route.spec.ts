/**
 * @vitest-environment node
 */
import { importJWK, jwtVerify } from 'jose'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const SIGNING_KEY = 'MC4CAQAwBQYDK2VwBCIEIEhvwr5ggytrutlZNh+va/OOlMaooDinOXzjRjPNw2Xr'
const VERIFYING_KEY = { crv: 'Ed25519', x: 'IUiFeuMQrCW3VIXOnxOMoqHo6sksi-0F04kCNLhAnwE', kty: 'OKP' }

const asked = (query: string, token: string | null = 'grant-token') =>
  GET(new Request(`http://localhost/api/internal/files/grant?${query}`, { headers: token ? { 'x-internal-token': token } : {} }))

async function claims(response: Response) {
  const { token, expiresAt } = (await response.json()) as { token: string; expiresAt: number }
  const { payload } = await jwtVerify(token, await importJWK(VERIFYING_KEY, 'EdDSA'), { audience: 'files' })
  return { payload, expiresAt }
}

describe('GET /api/internal/files/grant', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('FILES_GRANT_TOKEN', 'grant-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.stubEnv('FILES_SIGNING_KEY', SIGNING_KEY)
  })

  it('grants the agent a token for the office it names, until the run it serves ends', async () => {
    const until = Math.floor(Date.now() / 1000) + 2700

    const response = await asked(`organizationId=org_1&until=${until}`)

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const { payload, expiresAt } = await claims(response)
    expect(payload).toMatchObject({ org: 'org_1', actor: 'agent', exp: until })
    expect(expiresAt).toBe(until)
  })

  it('grants the shared corpus and a maintenance caller, and never the web actor', async () => {
    expect((await claims(await asked('organizationId=platform&actor=maintenance'))).payload).toMatchObject({ org: 'platform', actor: 'maintenance' })
    expect((await asked('organizationId=org_1&actor=web')).status).toBe(400)
    expect((await asked('organizationId=')).status).toBe(400)
  })

  it('refuses a caller without the grant token, the internal token included, which the file service holds', async () => {
    expect((await asked('organizationId=org_1', null)).status).toBe(403)
    expect((await asked('organizationId=org_1', 'test-token')).status).toBe(403)
  })

  it('refuses a run that has already ended', async () => {
    const ended = Math.floor(Date.now() / 1000) - 1

    expect((await asked(`organizationId=org_1&until=${ended}`)).status).toBe(400)
  })

  it('answers unavailable where the BFF holds no signing key', async () => {
    vi.stubEnv('FILES_SIGNING_KEY', '')

    expect((await asked('organizationId=org_1')).status).toBe(503)
  })
})
