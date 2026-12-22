// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { onRevisionCompareRequest, requestRevisionCompare, type RevisionCompareRequest } from './compare-request'

const request: RevisionCompareRequest = {
  older: { id: 'a', filename: 'Grundriss_B.pdf' },
  newer: { id: 'b', filename: 'Grundriss_C.pdf' },
  overlays: [],
  page: 2,
}

describe('requestRevisionCompare', () => {
  it('says no one took it once the host is gone', () => {
    const host = vi.fn()
    onRevisionCompareRequest(host)()
    expect(requestRevisionCompare(request)).toBe(false)
    expect(host).not.toHaveBeenCalled()
  })
})
