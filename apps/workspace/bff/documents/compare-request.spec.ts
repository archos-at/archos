import { describe, expect, it, vi } from 'vitest'
import { onRevisionCompareRequest, requestRevisionCompare, type RevisionCompareRequest } from './compare-request'

const request: RevisionCompareRequest = {
  older: { id: 'a', filename: 'Grundriss_B.pdf' },
  newer: { id: 'b', filename: 'Grundriss_C.pdf' },
  overlays: [],
  page: 2,
}

describe('requestRevisionCompare', () => {
  it('hands the request to the mounted host and says it was taken', () => {
    const host = vi.fn()
    const leave = onRevisionCompareRequest(host)
    expect(requestRevisionCompare(request)).toBe(true)
    expect(host).toHaveBeenCalledWith(request)
    leave()
  })

  it('says no one took it once the host is gone', () => {
    const host = vi.fn()
    onRevisionCompareRequest(host)()
    expect(requestRevisionCompare(request)).toBe(false)
    expect(host).not.toHaveBeenCalled()
  })
})
