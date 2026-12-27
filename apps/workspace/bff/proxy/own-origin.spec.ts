/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { ownOrigin } from './own-origin.js'

describe('ownOrigin', () => {
  it('is plain http on the port the server listens on', () => {
    expect(ownOrigin('127.0.0.1', 3060)).toBe('http://127.0.0.1:3060')
  })

  it('dials the loopback when the server listens on every address', () => {
    expect(ownOrigin('0.0.0.0', 3000)).toBe('http://127.0.0.1:3000')
  })

  it('dials the address the server is bound to', () => {
    expect(ownOrigin('10.1.2.3', 3000)).toBe('http://10.1.2.3:3000')
  })
})
