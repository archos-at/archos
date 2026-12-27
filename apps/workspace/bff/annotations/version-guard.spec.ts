// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { requireStillCurrent, VersionMovedError } from './version-guard'

describe('the Fassung a mark was read on, at the write', () => {
  it('lets the write through while it is still current', () => {
    expect(() => requireStillCurrent('v1', 'v1')).not.toThrow()
    expect(() => requireStillCurrent(null, null)).not.toThrow()
  })

  it('refuses it once another Fassung is current, or none is', () => {
    expect(() => requireStillCurrent('v2', 'v1')).toThrow(VersionMovedError)
    expect(() => requireStillCurrent(null, 'v1')).toThrow(VersionMovedError)
  })
})
