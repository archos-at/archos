import { vi } from 'vitest'

export const NETWORK_REFUSED_HEADER = 'x-vitest-network'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0'])

const isRuntimeFetch = (): boolean => Function.prototype.toString.call(globalThis.fetch).includes('[native code]') && !vi.isMockFunction(globalThis.fetch)

function refuseNodeNetwork(refused: ResponseInit): void {
  if (!isRuntimeFetch()) return
  const reach = globalThis.fetch
  const guarded = async (...[input, init]: Parameters<typeof fetch>): Promise<Response> => {
    const { protocol, hostname } = new URL(input instanceof Request ? input.url : input)
    const local = !protocol.startsWith('http') || LOOPBACK.has(hostname)
    return local ? reach(input, init) : new Response(null, refused)
  }
  globalThis.fetch = Object.assign(guarded, reach)
}

export function refuseNetwork(): void {
  const happyDOM = (globalThis as { happyDOM?: { settings: { fetch: { interceptor: unknown } } } }).happyDOM
  const refused = { status: 503, statusText: 'Network disabled in tests', headers: { [NETWORK_REFUSED_HEADER]: 'refused' } }
  if (!happyDOM) return refuseNodeNetwork(refused)
  type RefusingWindow = { Response: typeof Response; Headers: typeof Headers }
  happyDOM.settings.fetch.interceptor = {
    beforeAsyncRequest: async ({ window }: { window: RefusingWindow }) => new window.Response(null, refused),
    beforeSyncRequest: ({ request, window }: { request: Request; window: RefusingWindow }) => ({
      ...refused,
      ok: false,
      redirected: false,
      url: request.url,
      headers: new window.Headers(refused.headers),
      body: null,
    }),
  }
}
