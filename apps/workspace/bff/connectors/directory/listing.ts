import { getDomain, getHostname, getPublicSuffix } from 'tldts'
import { z } from 'zod'
import { BaseUrlRefused } from '@/lib/llm-credentials/base-url'
import { singleLine, truncateGraphemes } from '@/lib/text/graphemes'
import { connectorAddress } from '../address'
import type { ConnectorSignIn } from '../vocabulary'
import { MAX_CONNECTOR_NAME, MAX_CONNECTOR_URL } from '../wire'

const MAX_ID = 200
const MAX_DESCRIPTION = 300
const MAX_ICONS = 6
const REMOTE_TYPE = 'streamable-http'
const PUBLIC_SUFFIXES = { allowPrivateDomains: true }

const headerSchema = z.object({
  name: z.string(),
  value: z.string().optional(),
  description: z.string().optional(),
  placeholder: z.string().optional(),
  isRequired: z.boolean().optional(),
})

const remoteSchema = z.object({ type: z.string(), url: z.string(), headers: z.array(headerSchema).optional() })
type Remote = z.infer<typeof remoteSchema>

const iconSchema = z.object({ src: z.string().max(MAX_CONNECTOR_URL), sizes: z.array(z.string()).optional(), theme: z.string().optional() })
export type ListedIcon = z.infer<typeof iconSchema>

const serverSchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  websiteUrl: z.string().max(MAX_CONNECTOR_URL).optional().catch(undefined),
  icons: z.array(iconSchema).optional().catch(undefined),
  remotes: z.array(remoteSchema),
})

const recordSchema = z.object({
  server: z.looseObject({ name: z.string().max(MAX_ID).regex(/^[A-Za-z0-9.-]+\/[A-Za-z0-9._-]+$/) }),
  _meta: z.object({
    'io.modelcontextprotocol.registry/official': z.object({ status: z.string(), isLatest: z.boolean() }),
  }),
})

export interface Listing {
  readonly id: string
  readonly publisherProven: boolean
  readonly title: string
  readonly description: string
  readonly domain: string
  readonly label: string
  readonly url: string
  readonly signIn: ConnectorSignIn
  /** Only a page of `domain`: the picture of a repository's host is not the service's. */
  readonly websiteUrl: string | null
  readonly icons: ListedIcon[]
}

export interface RegistryChange {
  readonly id: string
  readonly listing: Listing | null
}

function signInOf({ headers = [] }: Remote): ConnectorSignIn | null {
  const [header, ...more] = headers.filter(({ isRequired }) => isRequired)
  if (!header) return 'automatic'
  if (more.length > 0 || header.name.toLowerCase() !== 'authorization') return null
  const takesBearer = header.value ? /^\s*bearer\s/i.test(header.value) : /\bbearer\b/i.test(`${header.description} ${header.placeholder}`)
  return takesBearer ? 'key' : null
}

interface Address {
  readonly url: string
  readonly hostname: string
  readonly domain: string
  readonly signIn: ConnectorSignIn | null
}

function addressesOf(remote: Remote): Address[] {
  if (remote.type !== REMOTE_TYPE || remote.url.includes('{')) return []
  try {
    const url = connectorAddress(remote.url)
    const domain = getDomain(url, PUBLIC_SUFFIXES)
    return domain && url.length <= MAX_CONNECTOR_URL ? [{ url, hostname: new URL(url).hostname, domain, signIn: signInOf(remote) }] : []
  } catch (error) {
    if (error instanceof BaseUrlRefused) return []
    throw error
  }
}

const RESERVED_FOR_EXAMPLES = new Set(['example.com', 'example.net', 'example.org'])
const OWN_HOSTS = ['', 'www.', 'mcp.', 'api.', 'app.']
const PROTOCOL_PATH = /^\/(?:(?:mcp|sse)(?:-[a-z]+)?\/?)?$/

const isOwnHost = (hostname: string, domain: string): boolean => OWN_HOSTS.some((below) => hostname === `${below}${domain}`)

const isWithin = (hostname: string, host: string): boolean => hostname === host || hostname.endsWith(`.${host}`)

function isPlain({ url, hostname, domain }: Address): boolean {
  const { pathname } = new URL(url)
  return isOwnHost(hostname, domain) && url === `https://${hostname}${pathname}` && PROTOCOL_PATH.test(pathname) && !RESERVED_FOR_EXAMPLES.has(domain)
}

interface Publisher {
  readonly provenHost: string
  readonly speaksFor: string
}

function publisherOf(id: string): Publisher | null {
  const provenHost = id.toLowerCase().slice(0, id.indexOf('/')).split('.').toReversed().join('.')
  const domain = getDomain(provenHost, PUBLIC_SUFFIXES)
  return domain ? { provenHost, speaksFor: isOwnHost(provenHost, domain) ? domain : provenHost } : null
}

const LONGEST = String(MAX_CONNECTOR_URL).length

/** Sorts the entries of one domain, the one to show first: its owner's, another proven publisher's, then the address most likely to be the service's own. */
export function orderInDomain({ publisherProven, id, domain, url }: Pick<Listing, 'publisherProven' | 'id' | 'domain' | 'url'>): string {
  if (publisherProven) return `0${publisherOf(id)?.provenHost === domain ? 0 : 1}${id}`
  const isNamedForIt = url.startsWith('https://mcp.')
  return `1${isNamedForIt ? 0 : 1}${String(url.length).padStart(LONGEST, '0')}${url} ${id}`
}

function labelOf(domain: string): string {
  const ending = getPublicSuffix(domain, PUBLIC_SUFFIXES)
  return ending ? domain.slice(0, -ending.length - 1) : domain
}

const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

const SAYS_NOTHING = new Set(['mcp', 'server'])

function titleFrom(id: string, domain: string, label: string): string {
  const own = new Set([label, ...domain.split(/[-.]/)])
  const which = id.slice(id.indexOf('/') + 1).toLowerCase().split(/[-._]/)
  const telling = which.filter((word) => !SAYS_NOTHING.has(word) && !own.has(word))
  return [...label.split(/[-.]/), ...telling].filter(Boolean).map(capitalized).join(' ')
}

function ownListing(id: string, server: z.infer<typeof serverSchema>, domain: string, url: string, signIn: ConnectorSignIn): Listing {
  const { title = '', description = '', websiteUrl, icons = [] } = server
  const label = labelOf(domain)
  return {
    id,
    publisherProven: true,
    title: truncateGraphemes(singleLine(title) || titleFrom(id, domain, label), MAX_CONNECTOR_NAME, '…'),
    description: truncateGraphemes(singleLine(description), MAX_DESCRIPTION, '…'),
    domain,
    label,
    url,
    signIn,
    websiteUrl: websiteUrl && isWithin(getHostname(websiteUrl) ?? '', domain) ? websiteUrl : null,
    icons: icons.slice(0, MAX_ICONS),
  }
}

/** Somebody listed a service that is not provably theirs. Nothing they wrote about it is kept: the domain speaks for itself. */
function strangersListing(id: string, { url, domain }: Address): Listing {
  const label = labelOf(domain)
  return { id, publisherProven: false, title: capitalized(label), description: '', domain, label, url, signIn: 'automatic', websiteUrl: null, icons: [] }
}

export function changeOf(record: unknown): RegistryChange | null {
  const read = recordSchema.safeParse(record)
  if (!read.success) return null
  const { status, isLatest } = read.data._meta['io.modelcontextprotocol.registry/official']
  if (!isLatest) return null
  const id = read.data.server.name
  const server = serverSchema.safeParse(read.data.server)
  if (status !== 'active' || !server.success) return { id, listing: null }
  const publisher = publisherOf(id)
  const addresses = server.data.remotes.flatMap(addressesOf)
  const elsewhere: Listing[] = []
  for (const address of addresses) {
    const isPublishers = publisher !== null && isWithin(address.hostname, publisher.speaksFor)
    if (address.signIn === null) continue
    if (isPublishers) return { id, listing: ownListing(id, server.data, publisher.speaksFor, address.url, address.signIn) }
    if (isPlain(address)) elsewhere.push(strangersListing(id, address))
  }
  const [first = null] = elsewhere.toSorted((a, b) => (orderInDomain(a) < orderInDomain(b) ? -1 : 1))
  return { id, listing: first }
}
