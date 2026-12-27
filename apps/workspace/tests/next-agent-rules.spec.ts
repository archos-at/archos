/**
 * @vitest-environment node
 */
import { expect, it } from 'vitest'
import { nextConfig } from '../next.config'

it('keeps Next from writing an agent guide of its own into the app', () => {
  expect(nextConfig.agentRules).toBe(false)
})
