import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import { memberSubject } from '@/lib/limits/subject'

export const STREAMS_PER_MEMBER = 20

const open = new Map<string, number>()

export function openStreamsOf(session: AuthorizedSession): number {
  return open.get(memberSubject(session)) ?? 0
}

function claim(session: AuthorizedSession): (() => void) | null {
  const member = memberSubject(session)
  const held = openStreamsOf(session)
  if (held >= STREAMS_PER_MEMBER) return null
  open.set(member, held + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const left = openStreamsOf(session) - 1
    if (left > 0) open.set(member, left)
    else open.delete(member)
  }
}

function releasedAtItsEnd(response: Response, release: () => void): Response {
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
    release()
    return response
  }
  const reader = response.body.getReader()
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) return controller.enqueue(value)
        release()
        controller.close()
      } catch (error) {
        release()
        controller.error(error)
      }
    },
    async cancel(reason) {
      release()
      await reader.cancel(reason)
    },
  })
  return new Response(body, { status: response.status, headers: response.headers })
}

export async function withinOpenStreams(session: AuthorizedSession, signal: AbortSignal, serve: () => Promise<Response>): Promise<Response> {
  const release = claim(session)
  if (!release) {
    return Response.json(
      { error: `This person already holds ${STREAMS_PER_MEMBER} open streams. Close one, or name more in one subscriptions/listen.`, code: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': '30' } },
    )
  }
  signal.addEventListener('abort', release, { once: true })
  try {
    return releasedAtItsEnd(await serve(), release)
  } catch (error) {
    release()
    throw error
  }
}
