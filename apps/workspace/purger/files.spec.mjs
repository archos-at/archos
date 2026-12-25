/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { importJWK, jwtVerify } from 'jose'
import { createForgetHome, homeNamed } from './files.js'
import { homeOf } from '../bff/files/home'
import { FILES_ROUTES } from '../bff/files/routes'
import chatHomes from '../tests/fixtures/chat-homes.json'

const SIGNER = 'MC4CAQAwBQYDK2VwBCIEIEhvwr5ggytrutlZNh+va/OOlMaooDinOXzjRjPNw2Xr'
const VERIFYING_KEY = { crv: 'Ed25519', x: 'IUiFeuMQrCW3VIXOnxOMoqHo6sksi-0F04kCNLhAnwE', kty: 'OKP' }
const IDS = ['11111111-2222-3333-4444-555555555555', 's_c1', 'weird id/with?marks', 'x'.repeat(300)]

describe('homeNamed', () => {
  it('names a project and a chat exactly as the web app does', () => {
    for (const id of IDS) {
      expect(homeNamed('project', id)).toBe(
        homeOf({ scope: 'project', projectId: id, conversationId: null, ownerUserId: null }),
      )
      expect(homeNamed('chat', id)).toBe(
        homeOf({ scope: 'session', projectId: null, conversationId: id, ownerUserId: null }),
      )
    }
  })

  it('names a chat as the agent does when it keeps a text there', () => {
    for (const [conversationId, home] of Object.entries(chatHomes.homes)) {
      expect(homeNamed('chat', conversationId)).toBe(home)
    }
  })
})

describe('createForgetHome', () => {
  it('asks the file service to forget the home, as the organization, with the internal token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 204 })
    const forgetHome = createForgetHome({ filesUrl: 'http://files:8700', filesToken: 'tok', fetchImpl, env: {} })

    await forgetHome('org1', 'project.p1')

    const [url, init] = fetchImpl.mock.calls[0]
    const route = FILES_ROUTES.forget_home
    expect(url).toBe(`http://files:8700${route.path.replace('{home}', 'project.p1')}`)
    expect(init.method).toBe(route.method)
    expect(init.headers).toEqual({ 'x-internal-token': 'tok', 'x-organization-id': 'org1' })
  })

  it('proves the organization by a maintenance token it signs, beside the retiring token while that is set', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 204 })
    const env = { FILES_SIGNING_KEY: SIGNER }

    await createForgetHome({ filesUrl: 'http://files:8700', filesToken: 'tok', fetchImpl, env })('org1', 'project.p1')
    await createForgetHome({ filesUrl: 'http://files:8700', filesToken: '', fetchImpl, env })('org1', 'project.p1')

    const [both, only] = fetchImpl.mock.calls.map(([, init]) => init.headers)
    expect(both).toMatchObject({ 'x-internal-token': 'tok', 'x-organization-id': 'org1' })
    expect(Object.keys(only)).toEqual(['authorization'])
    for (const sent of [both, only]) {
      const { payload } = await jwtVerify(sent.authorization.replace(/^Bearer /, ''), await importJWK(VERIFYING_KEY, 'EdDSA'), { audience: 'files' })
      expect(payload).toMatchObject({ org: 'org1', actor: 'maintenance' })
    }
  })

  it('sends no credential to a plain-HTTP public host, and keeps internal HTTP and HTTPS', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 204 })
    const env = { FILES_SIGNING_KEY: SIGNER }
    const forget = (filesUrl) => createForgetHome({ filesUrl, filesToken: '', fetchImpl, env })('org1', 'project.p1')

    await expect(forget('http://files.example.com')).rejects.toThrow(/plain HTTP to a non-internal host/)
    expect(fetchImpl).not.toHaveBeenCalled()
    await forget('http://files:8700')
    await forget('https://files.example.com')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('throws when the service does not confirm, so the queue row retries', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 503 })
    const forgetHome = createForgetHome({ filesUrl: 'http://files:8700', filesToken: 'tok', fetchImpl, env: {} })

    await expect(forgetHome('org1', 'chat.c1')).rejects.toThrow(/answered 503 when asked to forget chat\.c1/)
  })
})
