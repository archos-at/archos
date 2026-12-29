import { withAuth } from '@workos-inc/authkit-nextjs'
import { describe, expect, it, vi } from 'vitest'

import { readInitialAuth } from './initial-auth'

vi.mock('@workos-inc/authkit-nextjs', () => ({ withAuth: vi.fn() }))

describe('the sign-in handed to the browser with the page', () => {
  it('carries who is signed in and leaves the access token on the server', async () => {
    vi.mocked(withAuth).mockResolvedValue({ user: { id: 'user_1' }, sessionId: 'session_1', organizationId: 'org_1', accessToken: 'secret-token' } as never)

    const auth = await readInitialAuth()

    expect(auth).toEqual({ user: { id: 'user_1' }, sessionId: 'session_1', organizationId: 'org_1' })
    expect(JSON.stringify(auth)).not.toContain('secret-token')
  })

  it('says nobody where nobody is signed in', async () => {
    vi.mocked(withAuth).mockResolvedValue({ user: null })

    expect(await readInitialAuth()).toEqual({ user: null })
  })

  it('leaves the browser to ask where the server cannot say', async () => {
    vi.mocked(withAuth).mockRejectedValue(new Error('not covered by the middleware'))

    expect(await readInitialAuth()).toBeUndefined()
  })
})
