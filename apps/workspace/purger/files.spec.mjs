/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { createForgetHome, homeNamed } from './files.js'
import { homeOf } from '../bff/files/home'
import { FILES_ROUTES } from '../bff/files-contract.generated'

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
})

describe('createForgetHome', () => {
  it('asks the file service to forget the home, as the organization, with the internal token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 204 })
    const forgetHome = createForgetHome({ filesUrl: 'http://files:8700', internalToken: 'tok', fetchImpl })

    await forgetHome('org1', 'project.p1')

    const [url, init] = fetchImpl.mock.calls[0]
    const route = FILES_ROUTES.forget_home
    expect(url).toBe(`http://files:8700${route.path.replace('{home}', 'project.p1')}`)
    expect(init.method).toBe(route.method)
    expect(init.headers).toEqual({ 'x-internal-token': 'tok', 'x-organization-id': 'org1' })
  })

  it('throws when the service does not confirm, so the queue row retries', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 503 })
    const forgetHome = createForgetHome({ filesUrl: 'http://files:8700', internalToken: 'tok', fetchImpl })

    await expect(forgetHome('org1', 'chat.c1')).rejects.toThrow(/answered 503 when asked to forget chat\.c1/)
  })
})
