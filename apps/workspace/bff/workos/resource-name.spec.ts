// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { WORKOS_RESOURCE_NAME_LIMIT, workosResourceName } from './resource-name'

describe('workosResourceName', () => {
  it('leaves a name WorkOS takes as it is', () => {
    expect(workosResourceName('ä'.repeat(WORKOS_RESOURCE_NAME_LIMIT))).toBe('ä'.repeat(WORKOS_RESOURCE_NAME_LIMIT))
  })

  it('shortens a longer one to the limit, never through an emoji', () => {
    expect(workosResourceName('x'.repeat(49))).toHaveLength(WORKOS_RESOURCE_NAME_LIMIT)
    expect(workosResourceName(`${'x'.repeat(46)}🏠 house`)).toBe(`${'x'.repeat(46)}…`)
  })
})
