// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { nextShownVersion } from './shown-version'

const PLAN = { filename: 'EG.pdf', contentType: 'application/pdf' }
const shown = { id: 'doc-1', hash: 'sha256:v2', version: 0 }

describe('which version a view draws (#2183)', () => {
  it('counts a new version of the same document, so the view loads it afresh', () => {
    expect(nextShownVersion(shown, { ...PLAN, id: 'doc-1', contentHash: 'sha256:v3' }).version).toBe(1)
  })

  it('keeps the view of a model, which holds what a person looks at and offers the newer version itself', () => {
    const model = { filename: 'Haus.ifc', contentType: 'application/x-step' }
    expect(nextShownVersion(shown, { ...model, id: 'doc-1', contentHash: 'sha256:v3' })).toEqual({ id: 'doc-1', hash: 'sha256:v3', version: 0 })
  })

  it('keeps the view for another document, whose own effects switch it', () => {
    expect(nextShownVersion(shown, { ...PLAN, id: 'doc-2', contentHash: 'sha256:other' }).version).toBe(0)
  })

  it('keeps the view when the hash first arrives for a document opened without one', () => {
    expect(nextShownVersion({ ...shown, hash: null }, { ...PLAN, id: 'doc-1', contentHash: 'sha256:v2' }).version).toBe(0)
  })

  it('is the same object while nothing changed, so it sets no state', () => {
    expect(nextShownVersion(shown, { ...PLAN, id: 'doc-1', contentHash: 'sha256:v2' })).toBe(shown)
  })
})
