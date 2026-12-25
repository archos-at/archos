import { afterEach, describe, expect, test, vi } from 'vitest'
import { fullAddress, typedAddress } from './full-address'
import { leaveForSignIn } from './leave-for-sign-in'

afterEach(() => vi.unstubAllGlobals())

describe('the address a person types', () => {
  test.each([
    ['mcp.example.com/mcp', 'https://mcp.example.com/mcp'],
    [' https://mcp.example.com/mcp ', 'https://mcp.example.com/mcp'],
    ['', null],
    ['not an address', null],
    ['ftp://example.com', null],
  ])('%j becomes %j', (typed, address) => expect(fullAddress(typed)).toBe(address))
})

describe('a search that can only be an address', () => {
  test.each([
    ['https://mcp.example.com/mcp', 'https://mcp.example.com/mcp'],
    ['http://mcp.example.com', 'http://mcp.example.com'],
    ['mcp.example.com/mcp', 'https://mcp.example.com/mcp'],
    ['mcp.example.com:8443/', 'https://mcp.example.com:8443/'],
    ['bücher.example/mcp', 'https://bücher.example/mcp'],
  ])('%j is %j', (text, address) => expect(typedAddress(text)).toBe(address))

  test.each(['', 'https://', 'notes', 'example.com', 'AC/DC', 'Plan 1.2/3', 'z.B. Pläne/Listen', 'https://two words', 'ftp://example.com/a'])(
    '%j stays a search',
    (text) => expect(typedAddress(text)).toBeNull(),
  )
})

describe('leaving for the sign-in', () => {
  const leaving = () => {
    const assign = vi.fn()
    const settled = vi.fn()
    vi.stubGlobal('location', { assign })
    void leaveForSignIn('https://service.example/authorize').then(settled)
    return { assign, settled }
  }

  test('follows a web page only', async () => {
    const { assign } = leaving()

    await expect(leaveForSignIn('javascript:alert(1)')).rejects.toThrow()
    expect(assign.mock.calls).toEqual([['https://service.example/authorize']])
  })

  test('lasts while the page of the service is on its way, and ends where the person comes back', async () => {
    const { settled } = leaving()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settled).not.toHaveBeenCalled()

    window.dispatchEvent(new Event('pageshow'))
    await vi.waitFor(() => expect(settled).toHaveBeenCalled())
  })

  test('ends where the page never came', async () => {
    vi.useFakeTimers()
    const { settled } = leaving()
    await vi.advanceTimersByTimeAsync(60_000)
    vi.useRealTimers()

    expect(settled).toHaveBeenCalled()
  })
})
