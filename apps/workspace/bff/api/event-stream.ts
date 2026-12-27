const HEARTBEAT_MS = 25_000

export interface EventStreamWriter {
  write(chunk: string): void
  close(): void
}

interface EventStreamOptions {
  readonly label: string
  readonly retryMs: number
  /** Subscribes and returns what ends the subscription, or null when nothing was opened. */
  readonly subscribe: (writer: EventStreamWriter) => Promise<(() => Promise<void>) | null>
}

export function eventStreamResponse(request: Request, { label, retryMs, subscribe }: EventStreamOptions): Response {
  const encoder = new TextEncoder()
  let heartbeat: ReturnType<typeof setInterval> | null = null
  let release: (() => Promise<void>) | null = null
  let closed = false

  const teardown = async (): Promise<void> => {
    if (closed) return
    closed = true
    if (heartbeat) clearInterval(heartbeat)
    try {
      await release?.()
    } catch (error) {
      console.warn(`[${label}] unsubscribe failed:`, error)
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (chunk: string): void => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(chunk))
        } catch {
          void teardown()
        }
      }
      const close = (): void => {
        void teardown()
        try {
          controller.close()
        } catch {
          // Already closed by the cancel path.
        }
      }

      write(`retry: ${retryMs}\n\n`)
      write(': connected\n\n')
      heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS)

      const opened = await subscribe({ write, close })
      if (closed) {
        await opened?.().catch(() => {})
        return
      }
      release = opened

      request.signal.addEventListener('abort', () => void teardown(), { once: true })
      if (request.signal.aborted) await teardown()
    },
    cancel: teardown,
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
