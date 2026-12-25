/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { eventStreamResponse, type EventStreamWriter } from './event-stream'

const request = (signal?: AbortSignal) => new Request('http://localhost/api/stream', { signal })

function opened() {
  const release = vi.fn(async () => {})
  let writer: EventStreamWriter | null = null
  const subscribe = async (given: EventStreamWriter) => {
    writer = given
    return release
  }
  return { release, subscribe, writer: () => writer! }
}

describe('eventStreamResponse', () => {
  it('sends the retry time, then what the subscription writes, and ends when it closes', async () => {
    const { release, subscribe, writer } = opened()
    const response = eventStreamResponse(request(), { label: 'test', retryMs: 2_000, subscribe })
    await vi.waitFor(() => expect(writer()).not.toBeNull())

    writer().write('data: 1\n\n')
    writer().close()
    writer().write('data: 2\n\n')

    expect(response.headers.get('Content-Type')).toContain('text/event-stream')
    expect(await response.text()).toBe('retry: 2000\n\n: connected\n\ndata: 1\n\n')
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('releases the subscription once when the reader leaves', async () => {
    const abort = new AbortController()
    const { release, subscribe, writer } = opened()
    const response = eventStreamResponse(request(abort.signal), { label: 'test', retryMs: 2_000, subscribe })
    await vi.waitFor(() => expect(writer()).not.toBeNull())

    abort.abort()
    await response.body!.cancel()

    expect(release).toHaveBeenCalledTimes(1)
  })

  it('releases a subscription that opened after the reader had left', async () => {
    const release = vi.fn(async () => {})
    let open = (_: () => Promise<void>): void => {}
    const response = eventStreamResponse(request(), {
      label: 'test',
      retryMs: 2_000,
      subscribe: () => new Promise((resolve) => (open = resolve)),
    })

    await response.body!.cancel()
    open(release)

    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
  })
})
