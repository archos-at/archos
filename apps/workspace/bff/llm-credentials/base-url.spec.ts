/**
 * @vitest-environment node
 */
import type { LookupAddress } from 'node:dns'
import { createServer, get, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  assertSafeBaseUrl,
  BaseUrlRefused,
  checkedLookup,
  checkingLookup,
  isPublicAddress,
  pinnedLookup,
  publicOnlyConnector,
  type BaseUrlRefusal,
  type Resolve,
} from './base-url'

function refusalOf(check: () => void): BaseUrlRefusal | null {
  try {
    check()
    return null
  } catch (error) {
    expect(error).toBeInstanceOf(BaseUrlRefused)
    return (error as BaseUrlRefused).reason
  }
}

function at(...addresses: string[]): LookupAddress[] {
  return addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))
}

function resolvingTo(...answers: LookupAddress[][]): Resolve & { asked: string[] } {
  const asked: string[] = []
  return Object.assign(
    async (host: string) => {
      asked.push(host)
      return answers[Math.min(asked.length, answers.length) - 1] ?? []
    },
    { asked },
  )
}

function answerOf(lookup: NonNullable<Awaited<ReturnType<typeof checkedLookup>>>, all: boolean): Promise<unknown> {
  return new Promise((resolve, reject) =>
    lookup('gw.example.com', { all }, (error, address) => (error ? reject(error) : resolve(address))),
  )
}

describe('an office base URL', () => {
  afterEach(() => {
    vi.stubEnv('BYOK_ALLOW_PRIVATE_BASE_URLS', undefined)
  })

  it('is refused when it is no URL, not HTTPS, or carries credentials', () => {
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
  ])('is refused at %s', (_case, baseUrl) => {
    expect(refusalOf(() => assertSafeBaseUrl(baseUrl))).toBe('private-address')
  })

  it('is accepted at a public HTTPS endpoint', () => {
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

  it('is refused when its name resolves to a private address', async () => {
    await expect(checkedLookup('https://rebound.example.com/v1', resolvingTo(at('203.0.113.7', '10.0.0.8')))).rejects.toMatchObject({
      reason: 'resolves-private',
    })
    await expect(checkedLookup('https://metadata.example.com/v1', resolvingTo(at('169.254.169.254')))).rejects.toBeInstanceOf(
      BaseUrlRefused,
    )
  })

  it('is looked up once: a second answer naming a private address never reaches a connection', async () => {
    const rebinding = resolvingTo(at('8.8.8.8'), at('127.0.0.1'))
    const lookup = await checkedLookup('https://gw.example.com/v1', rebinding)
    expect(lookup).not.toBeNull()
    expect(await answerOf(lookup!, true)).toEqual(at('8.8.8.8'))
    expect(await answerOf(lookup!, false)).toBe('8.8.8.8')
    expect(rebinding.asked).toEqual(['gw.example.com'])
  })

  it('fails the connection when its name resolves to nothing', async () => {
    const lookup = await checkedLookup('https://nowhere.example.com/v1', resolvingTo([]))
    await expect(answerOf(lookup!, true)).rejects.toMatchObject({ code: 'ENOTFOUND' })
  })

  it('may reach a private network only when the operator allows it', async () => {
    vi.stubEnv('BYOK_ALLOW_PRIVATE_BASE_URLS', 'true')
    const resolve = resolvingTo(at('10.0.0.8'))
    expect(refusalOf(() => assertSafeBaseUrl('https://litellm.corp.internal/v1'))).toBeNull()
    await expect(checkedLookup('https://litellm.corp.internal/v1', resolve)).resolves.toBeNull()
    expect(resolve.asked).toEqual([])
  })
})

describe('a connection through the pinned lookup, which undici hands to net and tls', () => {
  let server: Server
  let port: number
  const reached: string[] = []

  beforeAll(async () => {
    server = createServer((request, response) => {
      reached.push(request.headers.host ?? '')
      response.end('{"data":[]}')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
  })

  it('goes to the checked address with the name kept, and never asks DNS again', async () => {
    const body = await new Promise<string>((resolve, reject) => {
      get({ host: 'pinned.invalid', port, path: '/v1/models', lookup: pinnedLookup(at('127.0.0.1')) }, (response) => {
        let text = ''
        response.on('data', (chunk) => (text += chunk))
        response.on('end', () => resolve(text))
      }).on('error', reject)
    })
    expect(body).toBe('{"data":[]}')
    expect(reached).toEqual([`pinned.invalid:${port}`])
  })
})

describe('a connection to an address nobody checked before', () => {
  const target = (address: string) => {
    const { protocol, hostname } = new URL(address)
    return { protocol, hostname, port: '443' }
  }
  const outcome = (address: string) => {
    const open = vi.fn()
    let refused: unknown = null
    publicOnlyConnector(open)(target(address), (...[error]) => {
      refused = error
    })
    return { opened: open.mock.calls.length > 0, refused: refused instanceof BaseUrlRefused ? refused.reason : refused }
  }

  it('opens to a public name', () => {
    expect(outcome('https://login.example.com/token')).toEqual({ opened: true, refused: null })
  })

  it.each([
    ['https://169.254.169.254/', 'private-address'],
    ['https://127.0.0.1/', 'private-address'],
    ['https://[::1]/', 'private-address'],
    ['https://workspace.archos.svc/', 'private-address'],
    ['http://login.example.com/', 'not-https'],
  ])('never opens to %s, wherever the address came from', (address, reason) => {
    expect(outcome(address)).toEqual({ opened: false, refused: reason })
  })

  const looked = (resolve: Resolve) =>
    new Promise((done) => {
      checkingLookup(resolve)('login.example.com', { all: true }, (error, addresses) => done(error ?? addresses))
    })

  it('checks what the name resolves to and connects to exactly that', async () => {
    expect(await looked(resolvingTo(at('93.184.216.34')))).toEqual(at('93.184.216.34'))
    expect(await looked(resolvingTo([...at('93.184.216.34'), ...at('10.0.0.8')]))).toMatchObject({ reason: 'resolves-private' })
  })
})
