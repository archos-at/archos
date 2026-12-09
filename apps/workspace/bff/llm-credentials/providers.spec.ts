/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }))

import { lookup } from 'node:dns/promises'
import {
  assertPublicBaseUrl,
  assertSafeBaseUrl,
  BaseUrlRefusedError,
  isKnownProvider,
  isPublicAddress,
  resolveBaseUrl,
  type BaseUrlRefusal,
} from './providers'

function refusalOf(check: () => void): BaseUrlRefusal | null {
  try {
    check()
    return null
  } catch (error) {
    expect(error).toBeInstanceOf(BaseUrlRefusedError)
    expect(error).toMatchObject({ status: 400, code: 'BASE_URL_REFUSED' })
    return (error as BaseUrlRefusedError).reason
  }
}

function resolvesTo(...addresses: string[]) {
  vi.mocked(lookup).mockResolvedValue(addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })) as never)
}

describe('llm-credentials providers', () => {
  afterEach(() => {
    vi.stubEnv('BYOK_ALLOW_PRIVATE_BASE_URLS', undefined)
    vi.mocked(lookup).mockReset()
  })

  it('knows the preset providers', () => {
    expect(isKnownProvider('openrouter')).toBe(true)
    expect(isKnownProvider('azure-openai')).toBe(true)
    expect(isKnownProvider('anthropic')).toBe(false)
  })

  it('resolves preset base URLs and rejects overriding them', () => {
    expect(resolveBaseUrl('openrouter', null)).toBe('https://openrouter.ai/api/v1')
    expect(resolveBaseUrl('openai', undefined)).toBe('https://api.openai.com/v1')
    expect(() => resolveBaseUrl('openrouter', 'https://evil.example/v1')).toThrow(/fixed endpoint/)
  })

  it('requires a base URL for azure/custom and strips trailing slashes', () => {
    expect(() => resolveBaseUrl('custom', null)).toThrow(/requires a base URL/)
    expect(resolveBaseUrl('custom', 'https://gw.example.com/v1/')).toBe('https://gw.example.com/v1')
  })

  it('refuses a base URL that is no URL, not HTTPS, or carries credentials', () => {
    expect(refusalOf(() => assertSafeBaseUrl('not a url'))).toBe('not-a-url')
    expect(refusalOf(() => assertSafeBaseUrl('http://gw.example.com/v1'))).toBe('not-https')
    expect(refusalOf(() => assertSafeBaseUrl('https://user:pw@gw.example.com/v1'))).toBe('credentials')
  })

  it.each([
    ['loopback', 'https://127.0.0.1/v1'],
    ['loopback written as one number', 'https://2130706433/v1'],
    ['IPv6 loopback', 'https://[::1]/v1'],
    ['private 10/8', 'https://10.0.0.5/v1'],
    ['private 172.16/12', 'https://172.16.0.1/v1'],
    ['private 192.168/16', 'https://192.168.1.1/v1'],
    ['carrier-grade NAT, where Alibaba keeps its metadata', 'https://100.100.100.200/v1'],
    ['the cloud metadata endpoint', 'https://169.254.169.254/latest/meta-data'],
    ['IPv6 unique local, where AWS keeps its metadata', 'https://[fd00:ec2::254]/latest'],
    ['IPv6 link-local', 'https://[fe80::1]/v1'],
    ['an IPv4-mapped private address', 'https://[::ffff:10.0.0.1]/v1'],
    ['a NAT64 private address', 'https://[64:ff9b::a00:1]/v1'],
    ['the unspecified address', 'https://0.0.0.0/v1'],
    ['localhost', 'https://localhost/v1'],
    ['a cluster service by its short name', 'https://frontend:3000/v1'],
    ['a cluster service by its namespace', 'https://qdrant.grid.svc/v1'],
    ['a cluster service by its full name', 'https://qdrant.grid.svc.cluster.local/v1'],
    ['a corporate internal name', 'https://llm.corp.internal/v1'],
  ])('refuses %s', (_case, baseUrl) => {
    expect(refusalOf(() => assertSafeBaseUrl(baseUrl))).toBe('private-address')
  })

  it('accepts public HTTPS endpoints', () => {
    expect(refusalOf(() => assertSafeBaseUrl('https://openrouter.ai/api/v1'))).toBeNull()
    expect(refusalOf(() => assertSafeBaseUrl('https://my-resource.openai.azure.com/openai/v1'))).toBeNull()
    expect(refusalOf(() => assertSafeBaseUrl('https://8.8.8.8/v1'))).toBeNull()
    expect(refusalOf(() => assertSafeBaseUrl('https://[2606:4700::1111]/v1'))).toBeNull()
  })

  it('classifies addresses by the special-purpose registries', () => {
    expect(isPublicAddress('8.8.8.8')).toBe(true)
    expect(isPublicAddress('2606:4700::1111')).toBe(true)
    expect(isPublicAddress('10.1.2.3')).toBe(false)
    expect(isPublicAddress('::ffff:127.0.0.1')).toBe(false)
    expect(isPublicAddress('not an address')).toBe(false)
  })

  it('refuses a public name that resolves to a private address', async () => {
    resolvesTo('203.0.113.7', '10.0.0.8')
    await expect(assertPublicBaseUrl('https://rebound.example.com/v1')).rejects.toMatchObject({
      code: 'BASE_URL_REFUSED',
      reason: 'resolves-private',
    })
    resolvesTo('169.254.169.254')
    await expect(assertPublicBaseUrl('https://metadata.example.com/v1')).rejects.toBeInstanceOf(BaseUrlRefusedError)
  })

  it('accepts a name that resolves to public addresses only', async () => {
    resolvesTo('8.8.8.8', '2606:4700::1111')
    await expect(assertPublicBaseUrl('https://gw.example.com/v1')).resolves.toBeUndefined()
  })

  it('honours the private-network escape hatch', async () => {
    vi.stubEnv('BYOK_ALLOW_PRIVATE_BASE_URLS', 'true')
    resolvesTo('10.0.0.8')
    expect(refusalOf(() => assertSafeBaseUrl('https://litellm.corp.internal/v1'))).toBeNull()
    await expect(assertPublicBaseUrl('https://litellm.corp.internal/v1')).resolves.toBeUndefined()
    expect(lookup).not.toHaveBeenCalled()
  })
})
