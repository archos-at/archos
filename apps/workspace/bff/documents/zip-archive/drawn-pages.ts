import 'server-only'
import { randomUUID } from 'node:crypto'
import { isApiError } from '@/lib/api/errors'
import { bestEffort } from '@/lib/best-effort'
import type { AuthorizedSession } from '@/lib/auth/types'
import { storeBlob } from '@/lib/files/blobs'
import { files } from '@/lib/files/client'
import { renderWikiPage } from '@/lib/pages/page-rendition'
import { inPool } from '@/lib/utils/in-pool'

const DRAWN_AT_ONCE = 4

export interface DrawnPages {
  readonly fileOf: ReadonlyMap<string, string>
  readonly forget: () => Promise<void>
}

async function pageAsPdf(session: AuthorizedSession, documentId: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await (await renderWikiPage(session, documentId)).arrayBuffer())
  } catch (error) {
    if (isApiError(error)) return null
    throw error
  }
}

/** The file service packs what it holds, so each PDF lies there until the archive is read. */
export async function drawPages(session: AuthorizedSession, documentIds: readonly string[], signal?: AbortSignal): Promise<DrawnPages> {
  const { organizationId } = session
  const home = `zip.${randomUUID()}`
  const fileOf = new Map<string, string>()
  const failures: unknown[] = []
  const forget = async (): Promise<void> => {
    if (documentIds.length > 0) await bestEffort(`forgetting the pages drawn for ${home}`, () => files.forgetHome(organizationId, home))
  }
  await inPool(documentIds, DRAWN_AT_ONCE, async (documentId) => {
    if (failures.length > 0) return
    try {
      signal?.throwIfAborted()
      const bytes = await pageAsPdf(session, documentId)
      if (bytes) fileOf.set(documentId, await storeBlob(organizationId, { home, contentType: 'application/pdf', bytes }))
    } catch (error) {
      failures.push(error)
    }
  })
  if (failures.length > 0) {
    await forget()
    throw failures[0]
  }
  return { fileOf, forget }
}

export function onceRead(from: Response, after: () => Promise<void>): Response {
  if (!from.body) return from
  const reader = from.body.getReader()
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const { done, value } = await reader.read()
          if (!done) return controller.enqueue(value)
          controller.close()
        } catch (error) {
          controller.error(error)
        }
        await after()
      },
      async cancel(reason) {
        await reader.cancel(reason).catch(() => undefined)
        await after()
      },
    },
    { highWaterMark: 0 },
  )
  return new Response(body, { status: from.status, headers: from.headers })
}
