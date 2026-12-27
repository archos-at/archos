import type { LookupAddress } from 'node:dns'
import { lookup } from 'node:dns/promises'
import type { LookupFunction } from 'node:net'
import ipaddr from 'ipaddr.js'
import { Agent, buildConnector } from 'undici'

const NAMES_ONLY_A_PRIVATE_NETWORK_KNOWS = ['localhost', 'local', 'localdomain', 'internal', 'svc']

export type BaseUrlRefusal = 'not-a-url' | 'not-https' | 'credentials' | 'private-address' | 'resolves-private'

const REFUSALS: Record<BaseUrlRefusal, string> = {
  'not-a-url': 'Base URL is not a valid URL',
  'not-https': 'Base URL must use HTTPS',
  credentials: 'Base URL must not embed credentials',
  'private-address': 'Base URL points at a private or local network address',
  'resolves-private': 'Base URL resolves to a private or local network address',
}

export class BaseUrlRefused extends Error {
  constructor(readonly reason: BaseUrlRefusal) {
    super(REFUSALS[reason])
    this.name = 'BaseUrlRefused'
  }
}

export type Resolve = (host: string) => Promise<LookupAddress[]>

const systemResolve: Resolve = (host) => lookup(host, { all: true })

export function isPublicAddress(address: string): boolean {
  return ipaddr.isValid(address) && ipaddr.process(address).range() === 'unicast'
}

function privateNetworksMayBeReached(): boolean {
  return (process.env.BYOK_ALLOW_PRIVATE_BASE_URLS ?? '').toLowerCase() === 'true'
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[(.*)\]$/, '$1').replace(/\.+$/, '').toLowerCase()
}

function onlyAPrivateNetworkKnows(host: string): boolean {
  return !host.includes('.') || NAMES_ONLY_A_PRIVATE_NETWORK_KNOWS.includes(host.slice(host.lastIndexOf('.') + 1))
}

export function assertSafeBaseUrl(effectiveBaseUrl: string): void {
  let url: URL
  try {
    url = new URL(effectiveBaseUrl)
  } catch {
    throw new BaseUrlRefused('not-a-url')
  }
  if (url.protocol !== 'https:') {
    throw new BaseUrlRefused('not-https')
  }
  if (url.username || url.password) {
    throw new BaseUrlRefused('credentials')
  }
  if (privateNetworksMayBeReached()) return
  const host = hostOf(url)
  if (ipaddr.isValid(host) ? !isPublicAddress(host) : onlyAPrivateNetworkKnows(host)) {
    throw new BaseUrlRefused('private-address')
  }
}

async function checkedAddresses(host: string, resolve: Resolve): Promise<LookupAddress[]> {
  if (ipaddr.isValid(host)) return [{ address: host, family: ipaddr.parse(host).kind() === 'ipv6' ? 6 : 4 }]
  const resolved = await resolve(host).catch((): LookupAddress[] => [])
  if (resolved.some(({ address }) => !isPublicAddress(address))) {
    throw new BaseUrlRefused('resolves-private')
  }
  return resolved
}

export function pinnedLookup(addresses: readonly LookupAddress[]): LookupFunction {
  return (hostname, options, callback) => {
    const [first] = addresses
    if (!first) {
      callback(Object.assign(new Error(`${hostname} does not resolve`), { code: 'ENOTFOUND' }), '', 0)
    } else if (options.all) {
      callback(null, [...addresses])
    } else {
      callback(null, first.address, first.family)
    }
  }
}

/** The lookup every connection to the base URL's host uses: the addresses checked here, so a second lookup cannot answer differently. */
export async function checkedLookup(effectiveBaseUrl: string, resolve: Resolve = systemResolve): Promise<LookupFunction | null> {
  assertSafeBaseUrl(effectiveBaseUrl)
  if (privateNetworksMayBeReached()) return null
  return pinnedLookup(await checkedAddresses(hostOf(new URL(effectiveBaseUrl)), resolve))
}

export async function publicAgentFor(effectiveBaseUrl: string, resolve?: Resolve): Promise<Agent> {
  const pinned = await checkedLookup(effectiveBaseUrl, resolve)
  return new Agent(pinned ? { connect: { lookup: pinned } } : {})
}

export function checkingLookup(resolve: Resolve = systemResolve): LookupFunction {
  return (hostname, options, callback) => {
    checkedAddresses(hostOf(new URL(`https://${hostname}`)), resolve).then(
      (addresses) => pinnedLookup(addresses)(hostname, options, callback),
      (error: NodeJS.ErrnoException) => callback(error, '', 0),
    )
  }
}

type Connector = ReturnType<typeof buildConnector>

export function publicOnlyConnector(open: Connector): Connector {
  return (target, callback) => {
    try {
      assertSafeBaseUrl(`${target.protocol}//${target.hostname}`)
    } catch (error) {
      callback(error as Error, null)
      return
    }
    open(target, callback)
  }
}

/** For addresses only known while the calls run (redirects, sign-in servers): every connection is checked when it is opened. */
export function publicOnlyAgent(options: Omit<Agent.Options, 'connect'> = {}, resolve: Resolve = systemResolve): Agent {
  const lookup = privateNetworksMayBeReached() ? {} : { lookup: checkingLookup(resolve) }
  return new Agent({ ...options, connect: publicOnlyConnector(buildConnector({ timeout: options.connectTimeout, ...lookup })) })
}
