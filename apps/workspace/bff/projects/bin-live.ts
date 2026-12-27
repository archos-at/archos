import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import type { RoomEvent } from '@/lib/annotations/room-types'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffortInBackground } from '@/lib/best-effort'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { isPageRow } from '@/lib/pages/page-rows'
import { documentRoomTopic } from '@/lib/realtime/document-topic'
import { publish } from '@/lib/realtime/hub'
import { inPool } from '@/lib/utils/in-pool'

const PUBLISH_CONCURRENCY = 8

export interface BinChange {
  state: 'binned' | 'restored'
  /** The document whose restore brings the page back; null where it went with a folder. */
  documentId: string | null
}

const pagesAmong = (organizationId: string, documentIds: readonly string[]): Promise<{ id: string }[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.organizationId, organizationId), inArray(documents.id, [...documentIds]), isPageRow()))
  )

/** Whoever has one of these pages open learns at once that it went to the bin, or came back. */
export function publishBinChanged(session: AuthorizedSession, documentIds: readonly string[], { state, documentId }: BinChange): void {
  if (documentIds.length === 0) return
  const event = {
    kind: 'bin.changed',
    state,
    documentId,
    actor: { peerId: null, userId: session.userId, name: session.name ?? session.email, kind: 'person' },
  } satisfies RoomEvent
  bestEffortInBackground('telling the readers of pages about the bin', async () => {
    const open = await pagesAmong(session.organizationId, documentIds)
    await inPool(open, PUBLISH_CONCURRENCY, ({ id }) => publish(documentRoomTopic(id), event))
  })
}
