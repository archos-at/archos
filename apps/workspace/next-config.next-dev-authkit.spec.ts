/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withNextDevAuthKit } from './next.config'

describe('next dev without WorkOS settings', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('gets placeholder AuthKit settings, so every /dev preview renders with no .env.local', () => {
    const env: Record<string, string | undefined> = { PORT: '3311' }

    withNextDevAuthKit(env)

    expect(env.WORKOS_CLIENT_ID).toBe('client_next_dev')
    expect(env.WORKOS_API_KEY).toBe('sk_test_next_dev')
    expect(env.WORKOS_COOKIE_PASSWORD?.length).toBeGreaterThanOrEqual(32)
    expect(env.NEXT_PUBLIC_WORKOS_REDIRECT_URI).toBe('http://localhost:3311/api/auth/callback')
    expect(env.WORKOS_REDIRECT_URI).toBe('http://localhost:3311/api/auth/callback')
  })

  it('keeps a configured WorkOS client, such as the local stack test double, as it is', () => {
    const env: Record<string, string | undefined> = { WORKOS_CLIENT_ID: 'client_local_stack', WORKOS_API_KEY: 'sk_test_x' }

    withNextDevAuthKit(env)

    expect(env).toEqual({ WORKOS_CLIENT_ID: 'client_local_stack', WORKOS_API_KEY: 'sk_test_x' })
  })

  it('fills nothing when sign-in is required, so a missing client fails loudly instead of at WorkOS', () => {
    const env: Record<string, string | undefined> = { REQUIRE_AUTH: 'true' }

    withNextDevAuthKit(env)

    expect(env).toEqual({ REQUIRE_AUTH: 'true' })
  })

  it('applies only to the development server, never to a build or a production server', async () => {
    const { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } = await import('next/constants')
    const { default: config } = await import('./next.config')
    for (const name of [
      'WORKOS_CLIENT_ID',
      'WORKOS_API_KEY',
      'WORKOS_COOKIE_PASSWORD',
      'NEXT_PUBLIC_WORKOS_REDIRECT_URI',
      'WORKOS_REDIRECT_URI',
      'REQUIRE_AUTH',
    ]) vi.stubEnv(name, '')

    config(PHASE_PRODUCTION_BUILD)
    config(PHASE_PRODUCTION_SERVER)
    expect(process.env.WORKOS_CLIENT_ID).toBe('')

    config(PHASE_DEVELOPMENT_SERVER)
    expect(process.env.WORKOS_CLIENT_ID).toBe('client_next_dev')
  })
})
