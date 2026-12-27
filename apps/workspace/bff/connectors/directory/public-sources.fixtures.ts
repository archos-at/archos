import type { Outbound } from '../outbound'

const OFFICIAL = 'io.modelcontextprotocol.registry/official'

export interface RegistryServer {
  name: string
  title?: string
  description?: string
  websiteUrl?: string
  icons?: unknown
  remotes?: Array<{ type: string; url: string; headers?: unknown[] }>
  status?: 'active' | 'deprecated' | 'deleted'
  isLatest?: boolean
  updatedAt?: Date
}

/** `com.example/mcp` with an address on example.com, as the registry answers it. */
export function registryRecord({ status = 'active', isLatest = true, updatedAt = new Date(), ...server }: RegistryServer): unknown {
  const domain = server.name.split('/')[0].split('.').toReversed().join('.')
  const listed = { description: 'What it does', version: '1.0.0', remotes: [{ type: 'streamable-http', url: `https://mcp.${domain}/mcp` }], ...server }
  return { server: listed, _meta: { [OFFICIAL]: { status, isLatest, updatedAt: updatedAt.toISOString() } } }
}

export interface PublicSources extends Outbound {
  servers: RegistryServer[]
  ranking: string[]
  /** What the registry answers instead, one status a request. */
  refusals: number[]
  rankingIsDown: boolean
  readonly asked: URL[]
}

/** The registry and the ranking as they answer over HTTP, with small pages. */
export function publicSources({ servers = [], ranking = [], pageSize = 2 }: { servers?: RegistryServer[]; ranking?: string[]; pageSize?: number } = {}): PublicSources {
  const asked: URL[] = []
  const sources: PublicSources = {
    servers,
    ranking,
    refusals: [],
    rankingIsDown: false,
    asked,
    close: async () => undefined,
    fetch: async (input) => {
      const url = new URL(String(input))
      asked.push(url)
      if (url.pathname.endsWith('.csv')) {
        if (sources.rankingIsDown) return new Response('down', { status: 503 })
        const lines = sources.ranking.map((domain, at) => `${at + 1},${at + 1},${domain},com,9,9`)
        return new Response(['GlobalRank,TldRank,Domain,TLD,RefSubNets,RefIPs', ...lines].join('\r\n'))
      }
      const refusal = sources.refusals.shift()
      if (refusal) return new Response('no', { status: refusal })
      const cursor = url.searchParams.get('cursor') ?? ''
      const since = url.searchParams.get('updated_since')
      const listed = sources.servers
        .filter(({ status, updatedAt = new Date() }) => (since ? updatedAt >= new Date(since) : status !== 'deleted'))
        .filter(({ name }) => name > cursor)
        .toSorted((a, b) => (a.name < b.name ? -1 : 1))
      const page = listed.slice(0, pageSize)
      const nextCursor = listed.length > pageSize ? page.at(-1)?.name : undefined
      return Response.json({ servers: page.map(registryRecord), metadata: { count: page.length, ...(nextCursor ? { nextCursor } : {}) } })
    },
  }
  return sources
}
