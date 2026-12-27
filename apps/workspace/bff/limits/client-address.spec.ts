import { describe, expect, it } from 'vitest'
import { clientAddress } from './client-address'

describe('clientAddress', () => {
  it('reads the address the gateway appended, never the one a client wrote before it', () => {
    expect(clientAddress('1.1.1.1, 203.0.113.7')).toBe('203.0.113.7')
    expect(clientAddress('203.0.113.7')).toBe('203.0.113.7')
  })

  it.each([undefined, null, '', ' , '])('has no address for %j', (header) => {
    expect(clientAddress(header)).toBeNull()
  })
})
