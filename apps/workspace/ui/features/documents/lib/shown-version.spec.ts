// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { nextShownVersion } from './shown-version'

const shown = { id: 'doc-1', hash: 'sha256:v2', version: 0 }

describe('which version a view draws (#2183)', () => {
  it('counts a new version of the same document, so the view loads it afresh', () => {
    expect(nextShownVersion(shown, { id: 'doc-1', contentHash: 'sha256:v3' }).version).toBe(1)
  })

  it('keeps the view for another document, whose own effects switch it', () => {
    expect(nextShownVersion(shown, { id: 'doc-2', contentHash: 'sha256:other' }).version).toBe(0)
  })

  it('keeps the view when the hash first arrives for a document opened without one', () => {
    expect(nextShownVersion({ ...shown, hash: null }, { id: 'doc-1', contentHash: 'sha256:v2' }).version).toBe(0)
  })

  it('is the same object while nothing changed, so it sets no state', () => {
    expect(nextShownVersion(shown, { id: 'doc-1', contentHash: 'sha256:v2' })).toBe(shown)
  })
})
