/**
 * @vitest-environment node
 */
import { expect, it } from 'vitest'
import { nextConfig } from './next.config'

it('leaves a refused request to the browser: Next would retry the redirect to the sign-in for ever', () => {
  expect(nextConfig.experimental?.useOffline ?? false).toBe(false)
})
