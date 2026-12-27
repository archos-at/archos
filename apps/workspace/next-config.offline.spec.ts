/**
 * @vitest-environment node
 */
import { expect, it } from 'vitest'
import { nextConfig } from './next.config'

it('lets a jump made without a connection wait for it, instead of leaving the open page', () => {
  expect(nextConfig.experimental?.useOffline).toBe(true)
})
