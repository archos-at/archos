/** Every API path this table does not map to a guest route is answered in the browser, never sent (ADR-0214). */
export const GUEST_API = '/api/guest'

export type GuestRoute = { kind: 'pass' } | { kind: 'refuse' } | { kind: 'guest'; path: string }

interface Rule {
  methods: readonly string[]
  path: RegExp
  to: (match: RegExpMatchArray) => string
}

const rulesFor = (documentId: string): Rule[] => {
  const doc = `/api/documents/${escape(encodeURIComponent(documentId))}`
  return [
    { methods: ['GET', 'POST'], path: new RegExp(`^${doc}/annotations$`), to: () => `${GUEST_API}/review/items` },
    { methods: ['POST'], path: new RegExp(`^${doc}/annotations/note$`), to: () => `${GUEST_API}/review/items/note` },
    {
      methods: ['GET', 'PATCH'],
      path: new RegExp(`^${doc}/annotations/([0-9a-fA-F-]{36})$`),
      to: (match) => `${GUEST_API}/review/items/${match[1]}`,
    },
    {
      methods: ['POST'],
      path: new RegExp(`^${doc}/annotations/([0-9a-fA-F-]{36})/replies$`),
      to: (match) => `${GUEST_API}/review/items/${match[1]}/replies`,
    },
    { methods: ['GET'], path: new RegExp(`^${doc}/review$`), to: () => `${GUEST_API}/review` },
    { methods: ['POST'], path: new RegExp(`^${doc}/review/visit$`), to: () => `${GUEST_API}/review/visit` },
    { methods: ['POST'], path: new RegExp(`^${doc}/review/response$`), to: () => `${GUEST_API}/review/response` },
    { methods: ['GET'], path: new RegExp(`^${doc}/file$`), to: () => `${GUEST_API}/review/file` },
  ]
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function guestRoute(method: string, url: string, documentId: string, origin: string): GuestRoute {
  let target: URL
  try {
    target = new URL(url, origin)
  } catch {
    return { kind: 'refuse' }
  }
  if (target.origin !== origin || !target.pathname.startsWith('/api/')) return { kind: 'pass' }
  if (target.pathname.startsWith(`${GUEST_API}/`)) return { kind: 'pass' }
  const verb = method.toUpperCase()
  for (const rule of rulesFor(documentId)) {
    const match = target.pathname.match(rule.path)
    if (match && rule.methods.includes(verb)) return { kind: 'guest', path: rule.to(match) }
  }
  return { kind: 'refuse' }
}

export const notHere = (): Response =>
  new Response(JSON.stringify({ error: 'Not found', code: 'NOT_FOUND' }), {
    status: 404,
    headers: { 'content-type': 'application/json' },
  })

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

export function installGuestFetch(documentId: string, host: { fetch: typeof fetch; location: { origin: string } } = window): () => void {
  const original = host.fetch
  const send = original.bind(host)
  const routed: typeof fetch = (input, init) => {
    const request = input instanceof Request ? input : null
    const method = init?.method ?? request?.method ?? 'GET'
    const route = guestRoute(method, urlOf(input), documentId, host.location.origin)
    if (route.kind === 'pass') return send(input, init)
    if (route.kind === 'refuse') return Promise.resolve(notHere())
    return send(request ? new Request(route.path, request) : route.path, init)
  }
  host.fetch = routed
  return () => {
    if (host.fetch === routed) host.fetch = original
  }
}
