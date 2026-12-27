import 'server-only'
import type { FetchLike } from '@modelcontextprotocol/client'
import * as undici from 'undici'
import { publicOnlyAgent } from '@/lib/llm-credentials/base-url'

const MAX_ANSWER_BYTES = 8 * 1024 * 1024
const CONNECT_TIMEOUT_MS = 10_000
const IDLE_TIMEOUT_MS = 90_000

/** A few hundred compressed bytes can hold gigabytes, and the limit on an answer counts what arrives, so nothing compressed is read. */
export function uncompressed(answer: Response): Response {
  const encoding = answer.headers.get('content-encoding')
  if (encoding && encoding.toLowerCase() !== 'identity') {
    void answer.body?.cancel().catch(() => undefined)
    throw new TypeError(`The server answered in ${encoding}, which it was asked not to`)
  }
  return answer
}

export interface Outbound {
  readonly fetch: FetchLike
  readonly close: () => Promise<void>
}

export function openOutbound({ maxAnswerBytes = MAX_ANSWER_BYTES }: { maxAnswerBytes?: number } = {}): Outbound {
  const dispatcher = publicOnlyAgent({
    maxResponseSize: maxAnswerBytes,
    connectTimeout: CONNECT_TIMEOUT_MS,
    headersTimeout: IDLE_TIMEOUT_MS,
    bodyTimeout: IDLE_TIMEOUT_MS,
  })
  return {
    fetch: async (url, init) => {
      const reads = (init?.method ?? 'GET').toUpperCase() === 'GET'
      const headers = new Headers(init?.headers)
      headers.set('accept-encoding', 'identity')
      // Node's own fetch speaks the dispatcher protocol of the undici inside it, not this package's. Bun's undici has no wrapper.
      const through = 'Dispatcher1Wrapper' in undici ? new undici.Dispatcher1Wrapper(dispatcher) : dispatcher
      return uncompressed(await fetch(url, { redirect: reads ? 'follow' : 'error', ...init, headers, dispatcher: through } as RequestInit))
    },
    close: () => dispatcher.destroy(),
  }
}
