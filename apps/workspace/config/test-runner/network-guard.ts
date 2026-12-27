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

class InertEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readonly CONNECTING = InertEventSource.CONNECTING
  readonly OPEN = InertEventSource.OPEN
  readonly CLOSED = InertEventSource.CLOSED
  readonly url: string
  readonly withCredentials = false
  readyState = InertEventSource.CONNECTING
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null

  constructor(url: string | URL) {
    this.url = String(url)
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  dispatchEvent(): boolean {
    return false
  }
  close(): void {
    this.readyState = InertEventSource.CLOSED
  }
}

type PageSettings = { enableIframePageLoading: boolean; fetch: { interceptor: unknown } }

export function refuseNetwork(): void {
  globalThis.EventSource ??= InertEventSource as unknown as typeof EventSource
  const happyDOM = (globalThis as { happyDOM?: { settings: PageSettings } }).happyDOM
  const refused = { status: 503, statusText: 'Network disabled in tests', headers: { [NETWORK_REFUSED_HEADER]: 'refused' } }
  if (!happyDOM) return refuseNodeNetwork(refused)
  type RefusingWindow = { Response: typeof Response; Headers: typeof Headers }
  happyDOM.settings.enableIframePageLoading = true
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
