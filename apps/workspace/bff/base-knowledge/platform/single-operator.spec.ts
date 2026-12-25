/**
 * @vitest-environment node
 *
 * The switch is off unless the deployment says exactly `true`: prod sets
 * nothing, and anything else keeps four eyes.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

const { singleOperator } = await import('./single-operator')

describe('singleOperator', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each([undefined, '', 'false', '1'])('is off for %j', (value) => {
    vi.stubEnv('KNOWLEDGE_SINGLE_OPERATOR', value)
    expect(singleOperator()).toBe(false)
  })

  it.each(['true', ' TRUE '])('is on for %j', (value) => {
    vi.stubEnv('KNOWLEDGE_SINGLE_OPERATOR', value)
    expect(singleOperator()).toBe(true)
  })
})
