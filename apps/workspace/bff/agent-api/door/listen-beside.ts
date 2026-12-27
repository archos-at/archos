import 'server-only'

const FRAME_END = '\n\n'

export interface BesideStream {
  readonly granted: Record<string, unknown>
  readonly frames: AsyncGenerator<string, void, undefined>
  cancel(): void
}

async function* framesOf(reader: ReadableStreamDefaultReader<Uint8Array>): AsyncGenerator<string, void, undefined> {
  const decoder = new TextDecoder()
  let pending = ''
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    pending += decoder.decode(read.value, { stream: true })
    const frames = pending.split(FRAME_END)
    pending = frames.pop() ?? ''
    for (const frame of frames) yield frame + FRAME_END
  }
}

export function messageOf(frame: string): { method?: string; result?: unknown; params?: { notifications?: Record<string, unknown> } } | null {
  const data = frame.split('\n').find((line) => line.startsWith('data:'))
  return data === undefined ? null : JSON.parse(data.slice('data:'.length))
}

export async function besideStreamOf(response: Response): Promise<BesideStream | null> {
  const reader = response.headers.get('content-type')?.includes('text/event-stream') ? response.body?.getReader() : undefined
  if (!reader) return null
  const frames = framesOf(reader)
  for (let next = await frames.next(); !next.done; next = await frames.next()) {
    const message = messageOf(next.value)
    if (message?.method !== 'notifications/subscriptions/acknowledged') continue
    return { granted: message.params?.notifications ?? {}, frames, cancel: () => void reader.cancel().catch(() => undefined) }
  }
  return null
}
