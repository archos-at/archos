import 'server-only'
import { bestEffortInBackground } from '@/lib/best-effort'
import type { RoomEvent } from '@/lib/annotations/room-types'
import { documentRoomTopic } from '@/lib/realtime/document-topic'
import { publish } from '@/lib/realtime/hub'

/** Whoever has the document open learns that it was handed in, taken back or decided, and with it whether they may write. */
export const publishStandingChanged = (documentId: string): void =>
  bestEffortInBackground(`telling the readers of document ${documentId} where it stands`, () => publish(documentRoomTopic(documentId), { kind: 'standing.changed' } satisfies RoomEvent))

export function publishNameChanged(documentId: string): void {
  bestEffortInBackground(`telling the readers of document ${documentId} its new name`, () => publish(documentRoomTopic(documentId), { kind: 'name.changed' } satisfies RoomEvent))
}
