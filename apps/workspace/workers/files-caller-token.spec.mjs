/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { importJWK, jwtVerify } from 'jose'
import { FILES_TOKEN_LONGEST_SECONDS, FilesDeadlinePassed, FilesDestinationUnsafe, filesCallerHeaders, mintFilesToken } from './files-caller-token.js'

const PRIVATE = 'MC4CAQAwBQYDK2VwBCIEIEhvwr5ggytrutlZNh+va/OOlMaooDinOXzjRjPNw2Xr'
const PUBLIC = { crv: 'Ed25519', x: 'IUiFeuMQrCW3VIXOnxOMoqHo6sksi-0F04kCNLhAnwE', kty: 'OKP' }
const env = { FILES_SIGNING_KEY: PRIVATE }
const NOW = Date.UTC(2026, 11, 9, 12) / 1000

async function verified(token) {
  const { payload, protectedHeader } = await jwtVerify(token, await importJWK(PUBLIC, 'EdDSA'), {
    audience: 'files',
    currentDate: new Date(NOW * 1000),
  })
  return { payload, protectedHeader }
}

describe('mintFilesToken', () => {
  it('signs a token for the file service that names the office, the actor and when it ends', async () => {
    const minted = await mintFilesToken({ organizationId: 'org_1', actor: 'web', env, now: NOW * 1000 })

    const { payload, protectedHeader } = await verified(minted.token)
    expect(protectedHeader.alg).toBe('EdDSA')
    expect(payload).toMatchObject({ aud: 'files', org: 'org_1', actor: 'web', exp: NOW + 300 })
    expect(minted.expiresAt).toBe(NOW + 300)
  })

  it('binds a run token to the run deadline, never past the longest life', async () => {
    const run = await mintFilesToken({ organizationId: 'org_1', actor: 'agent', until: NOW + 2700, env, now: NOW * 1000 })
    expect((await verified(run.token)).payload.exp).toBe(NOW + 2700)

    const endless = await mintFilesToken({ organizationId: 'org_1', actor: 'agent', until: NOW + 10 ** 6, env, now: NOW * 1000 })
    expect(endless.expiresAt).toBe(NOW + FILES_TOKEN_LONGEST_SECONDS)

  })

  it('refuses a run deadline that has passed, never turning it into a fresh token', async () => {
    for (const until of [NOW - 1, NOW]) {
      await expect(mintFilesToken({ organizationId: 'org_1', actor: 'agent', until, env, now: NOW * 1000 })).rejects.toBeInstanceOf(FilesDeadlinePassed)
    }
  })

  it('mints nothing in a process that holds no signing key', async () => {
    expect(await mintFilesToken({ organizationId: 'org_1', actor: 'maintenance', env: {}, now: NOW * 1000 })).toBeNull()
  })
})

describe('filesCallerHeaders', () => {
  it('sends the token, and the retiring token while it is set, to an internal or HTTPS file service', async () => {
    for (const filesUrl of ['http://files:8700', 'http://localhost:8700', 'https://files.example.com']) {
      const headers = await filesCallerHeaders({ organizationId: 'org_1', actor: 'web', filesUrl, retiringToken: 'tok', env })
      expect(Object.keys(headers).sort()).toEqual(['authorization', 'x-internal-token', 'x-organization-id'])
    }
  })

  it('withholds every credential from a plain-HTTP public host', async () => {
    for (const retiringToken of ['', 'tok']) {
      await expect(
        filesCallerHeaders({ organizationId: 'org_1', actor: 'web', filesUrl: 'http://files.example.com', retiringToken, env }),
      ).rejects.toBeInstanceOf(FilesDestinationUnsafe)
    }
  })

  it('has nothing to send where neither a signing key nor the retiring token is set', async () => {
    expect(await filesCallerHeaders({ organizationId: 'org_1', actor: 'web', filesUrl: 'http://files.example.com', env: {} })).toEqual({})
  })
})
